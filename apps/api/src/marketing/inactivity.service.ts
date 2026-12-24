import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppConfig } from '../config';
import { MailService } from '../common/mail.service';
import { PrismaService } from '../prisma.service';
import { MarketingService } from './marketing.service';
import { TemplatesService } from './templates.service';

export const INACTIVITY_DAYS = 30;
const MAX_ATTEMPTS = 5;

interface Row { card_id: string; user_id: string; email: string; first_name: string | null; locale: string; last_at: Date; days: number; reward: string; cycle: string }

/**
 * Relance automatique des clients inactifs (option par commerce, DESACTIVEE par defaut).
 *  - eligibilite : dernier achat valide (non annule) il y a 30 jours ou plus, en jours du fuseau du commerce ;
 *  - uniquement les clients ayant accepte les offres de CE commerce, avec adresse e-mail verifiee ;
 *  - au plus UNE relance par periode d'inactivite (cle unique carte + date du dernier achat) : un nouvel achat ouvre un futur cycle ;
 *  - eligibilite, consentement, absence de nouvel achat et statut du commerce sont reverifies JUSTE avant chaque envoi ;
 *  - aucun envoi retroactif : sans « inclure les clients deja inactifs », seuls ceux devenus inactifs apres l'activation sont relances.
 */
@Injectable()
export class InactivityService {
  private log = new Logger('inactivity');
  constructor(
    @Inject(PrismaService) private prisma: PrismaService,
    @Inject(MailService) private mail: MailService,
    @Inject(MarketingService) private mk: MarketingService,
    @Inject(TemplatesService) private tpl: TemplatesService,
    @Inject('CONFIG') private cfg: AppConfig,
  ) {}

  /** Cartes eligibles du commerce (ou d'une seule carte, pour la reverification avant envoi). */
  private eligibleSql(merchantId: string, cardId?: string) {
    return Prisma.sql`
      WITH m AS (SELECT m.id, m.timezone, r.include_existing, r.enabled_at, r.days FROM merchants m JOIN inactivity_reminders r ON r.merchant_id = m.id
                 WHERE m.id = ${merchantId}::uuid AND m.status = 'ACTIVE' AND r.enabled AND NOT r.paused),
      lp AS (
        SELECT c.id AS card_id, c.user_id, u.email, u.first_name, u.locale, p.reward_label AS reward, m.timezone, m.include_existing, m.enabled_at, m.days AS gap,
          (SELECT max(o.created_at) FROM loyalty_operations o WHERE o.card_id = c.id AND o.type = 'PURCHASE'
             AND NOT EXISTS (SELECT 1 FROM loyalty_operations r2 WHERE r2.reverses_operation_id = o.id)) AS last_at
        FROM loyalty_cards c JOIN users u ON u.id = c.user_id JOIN loyalty_programs p ON p.id = c.program_id, m
        WHERE c.merchant_id = ${merchantId}::uuid AND c.status = 'ACTIVE' AND u.status = 'ACTIVE'
          AND c.marketing_consent = true AND u.email_verified_at IS NOT NULL
          ${cardId ? Prisma.sql`AND c.id = ${cardId}::uuid` : Prisma.empty}
      )
      SELECT card_id, user_id, email, first_name, locale, reward, last_at,
        ((now() AT TIME ZONE timezone)::date - (last_at AT TIME ZONE 'UTC' AT TIME ZONE timezone)::date)::int AS days,
        to_char(last_at AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISSMS') AS cycle
      FROM lp
      WHERE last_at IS NOT NULL
        AND (now() AT TIME ZONE timezone)::date - (last_at AT TIME ZONE 'UTC' AT TIME ZONE timezone)::date >= gap
        AND (include_existing OR enabled_at IS NULL OR last_at + make_interval(days => gap) >= enabled_at)
        AND NOT EXISTS (SELECT 1 FROM inactivity_deliveries d WHERE d.card_id = lp.card_id AND d.cycle_key = to_char(last_at AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISSMS') AND d.status <> 'PENDING')
      ORDER BY last_at LIMIT 500`;
  }

  /** Audience eligible et clients exclus (avec le motif), pour l'apercu avant activation. */
  async audience(merchantId: string) {
    const days = (await this.prisma.inactivityReminder.findUnique({ where: { merchantId }, select: { days: true } }))?.days ?? INACTIVITY_DAYS;
    const [a] = await this.prisma.$queryRaw<{ inactive: bigint; eligible: bigint; no_consent: bigint; unverified: bigint; reminded: bigint; before: bigint }[]>`
      WITH lp AS (
        SELECT c.id, c.marketing_consent AS consent, (u.email_verified_at IS NOT NULL) AS verified, c.created_at,
          (SELECT max(o.created_at) FROM loyalty_operations o WHERE o.card_id = c.id AND o.type = 'PURCHASE'
             AND NOT EXISTS (SELECT 1 FROM loyalty_operations r2 WHERE r2.reverses_operation_id = o.id)) AS last_at
        FROM loyalty_cards c JOIN users u ON u.id = c.user_id WHERE c.merchant_id = ${merchantId}::uuid AND c.status = 'ACTIVE' AND u.status = 'ACTIVE'
      ), mm AS (SELECT timezone FROM merchants WHERE id = ${merchantId}::uuid),
      rem AS (SELECT include_existing, enabled_at FROM inactivity_reminders WHERE merchant_id = ${merchantId}::uuid),
      x AS (SELECT lp.*, ((now() AT TIME ZONE mm.timezone)::date - (lp.last_at AT TIME ZONE 'UTC' AT TIME ZONE mm.timezone)::date) AS days,
              EXISTS (SELECT 1 FROM inactivity_deliveries d WHERE d.card_id = lp.id AND d.cycle_key = to_char(lp.last_at AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISSMS') AND d.status <> 'PENDING') AS reminded,
              (SELECT NOT include_existing AND enabled_at IS NOT NULL AND lp.last_at + make_interval(days => ${days}::int) < enabled_at FROM rem) AS before_act
            FROM lp, mm WHERE lp.last_at IS NOT NULL)
      SELECT count(*) FILTER (WHERE days >= ${days}::int) AS inactive,
        count(*) FILTER (WHERE days >= ${days}::int AND consent AND verified AND NOT reminded AND coalesce(NOT before_act, true)) AS eligible,
        count(*) FILTER (WHERE days >= ${days}::int AND NOT consent) AS no_consent,
        count(*) FILTER (WHERE days >= ${days}::int AND consent AND NOT verified) AS unverified,
        count(*) FILTER (WHERE days >= ${days}::int AND consent AND verified AND reminded) AS reminded,
        count(*) FILTER (WHERE days >= ${days}::int AND consent AND verified AND NOT reminded AND coalesce(before_act, false)) AS before
      FROM x`;
    return { inactive: Number(a.inactive), eligible: Number(a.eligible), excluded: { noConsent: Number(a.no_consent), emailNotVerified: Number(a.unverified), alreadyReminded: Number(a.reminded), inactiveBeforeActivation: Number(a.before) } };
  }

  async history(merchantId: string) {
    const [counts, rows] = await Promise.all([
      this.prisma.inactivityDelivery.groupBy({ by: ['status'], where: { merchantId }, _count: true }),
      this.prisma.inactivityDelivery.findMany({ where: { merchantId }, orderBy: { createdAt: 'desc' }, take: 50, select: { id: true, cardId: true, status: true, reason: true, attempts: true, createdAt: true, updatedAt: true } }),
    ]);
    return {
      counts: Object.fromEntries(counts.map((c) => [c.status, c._count])),
      rows: rows.map((r) => ({ id: r.id, cardRef: r.cardId.slice(-6).toUpperCase(), status: r.status, reason: r.reason, attempts: r.attempts, at: r.createdAt, updatedAt: r.updatedAt })),
    };
  }

  /** Passage planifie : sur tous les commerces dont la relance est active. Idempotent et sur a executer en parallele. */
  async run() {
    const merchants = await this.prisma.inactivityReminder.findMany({ where: { enabled: true, paused: false, merchantId: { in: (await this.prisma.merchant.findMany({ where: { status: 'ACTIVE' }, select: { id: true } })).map((x) => x.id) } }, select: { merchantId: true } });
    let sent = 0, skipped = 0, failed = 0;
    for (const { merchantId } of merchants) {
      // Reprise apres incident : envois restes PENDING (plantage entre la reservation et l'envoi).
      const stuck = await this.prisma.inactivityDelivery.findMany({ where: { merchantId, status: 'PENDING', attempts: { lt: MAX_ATTEMPTS }, updatedAt: { lt: new Date(Date.now() - 10 * 60_000) } }, select: { id: true } });
      const rows = await this.prisma.$queryRaw<Row[]>(this.eligibleSql(merchantId));
      for (const r of rows) {
        const claim = await this.prisma.inactivityDelivery.createMany({ data: [{ merchantId, cardId: r.card_id, cycleKey: r.cycle }], skipDuplicates: true });
        if (claim.count !== 1) continue; // deja reserve/traite (autre execution, ou periode deja relancee)
        const res = await this.sendOne(merchantId, r.card_id, r.cycle);
        if (res === 'ACCEPTED' || res === 'SIMULATED') sent++; else if (res === 'SKIPPED') skipped++; else if (res === 'FAILED') failed++;
      }
      for (const s of stuck) {
        const d = await this.prisma.inactivityDelivery.findUnique({ where: { id: s.id } });
        if (d?.status === 'PENDING') { const res = await this.sendOne(merchantId, d.cardId, d.cycleKey); if (res === 'ACCEPTED' || res === 'SIMULATED') sent++; }
      }
    }
    return { sent, skipped, failed };
  }

  /** Envoi d'une relance deja reservee : reverifie TOUT juste avant, puis envoie et consigne le resultat. */
  async sendOne(merchantId: string, cardId: string, cycle: string): Promise<'ACCEPTED' | 'SIMULATED' | 'SKIPPED' | 'FAILED' | 'PENDING'> {
    const key = { cardId_cycleKey: { cardId, cycleKey: cycle } };
    const set = (status: string, reason?: string, inc = 0) => this.prisma.inactivityDelivery.update({ where: key, data: { status, reason: reason ?? null, ...(inc ? { attempts: { increment: inc } } : {}) } });
    try {
      // Reverification : l'eligibilite complete est recalculee sur cette seule carte (consentement retire, nouvel achat,
      // commerce suspendu, relance en pause ou desactivee, adresse invalide...). La periode doit etre la meme.
      const [fresh] = await this.prisma.$queryRaw<Row[]>(this.eligibleSql(merchantId, cardId));
      if (!fresh || fresh.cycle !== cycle) { await set('SKIPPED', 'Plus éligible au moment de l’envoi (achat récent, consentement retiré, relance en pause ou commerce inactif).'); return 'SKIPPED'; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fresh.email)) { await set('FAILED', 'Adresse e-mail invalide.'); return 'FAILED'; }
      const m = await this.prisma.merchant.findUniqueOrThrow({ where: { id: merchantId }, select: { name: true, primaryColor: true } });
      const c = await this.tpl.content('INACTIVITY', fresh.locale, { firstName: fresh.first_name ?? '', merchantName: m.name, daysInactive: fresh.days, rewardLabel: fresh.reward }, merchantId);
      const res = await this.mail.deliver(fresh.email, {
        ...c, eyebrow: m.name, brandColor: m.primaryColor,
        cta: { label: 'Voir ma carte', url: `${this.cfg.publicBaseUrl}/mes-cartes/${cardId}` },
        footnote: `Vous recevez ce message car vous avez accepté les offres de ${m.name}. Se désinscrire : ${this.mk.unsubscribeUrl(cardId)}`,
      }, { marketing: true });
      if (res.error === 'QUOTA') { await set('PENDING', 'Quota quotidien d’e-mails atteint : nouvel essai au prochain passage.', 1); return 'PENDING'; }
      if (res.sent) { await set('ACCEPTED'); return 'ACCEPTED'; }
      if (res.transport === 'dev') { await set('SIMULATED', 'Aucun SMTP configuré : message simulé, non envoyé.'); return 'SIMULATED'; }
      const d = await this.prisma.inactivityDelivery.findUnique({ where: key });
      if ((d?.attempts ?? 0) + 1 >= MAX_ATTEMPTS) { await set('FAILED', `Échec d’envoi (${res.error ?? 'erreur'}).`, 1); return 'FAILED'; }
      await set('PENDING', `Échec temporaire (${res.error ?? 'erreur'}) : nouvel essai prévu.`, 1); return 'PENDING';
    } catch (e) {
      this.log.warn(`relance: ${e instanceof Error ? e.message : 'erreur'}`);
      await set('PENDING', 'Erreur interne : nouvel essai prévu.', 1).catch(() => undefined);
      return 'PENDING';
    }
  }
}
