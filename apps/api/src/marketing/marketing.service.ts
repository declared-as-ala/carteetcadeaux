import { Inject, Injectable, Logger } from '@nestjs/common';
import { Channel } from '@prisma/client';
import { AppConfig } from '../config';
import { hmac, safeEqual } from '../common/crypto';
import { MailService } from '../common/mail.service';
import { PrismaService } from '../prisma.service';
import { OutboxService, Rooms } from '../realtime/outbox.service';
import { RealtimeService } from '../realtime/realtime.service';
import { fill } from './templates.service';

export const SEGMENTS = ['ALL', 'NEW', 'REGULAR', 'INACTIVE', 'NEAR_REWARD', 'REWARD_AVAILABLE', 'LAST_VISIT', 'CARDS'] as const;
export type Segment = (typeof SEGMENTS)[number];
export interface SegmentParams { days?: number; minVisits?: number; missing?: number; minDays?: number; maxDays?: number; cardIds?: string[]; emailOnly?: boolean }

export const AUTOMATIONS = {
  WELCOME: { title: 'Bienvenue !', body: 'Merci d’avoir rejoint notre programme de fidélité. À très vite !', delayDays: 0, service: false },
  INACTIVE: { title: 'Vous nous manquez', body: 'Cela fait un moment ! Passez nous voir : votre carte vous attend.', delayDays: 30, service: false },
  ONE_LEFT: { title: 'Plus qu’un passage !', body: 'Encore un passage et votre cadeau est à vous.', delayDays: 0, service: false },
  REWARD_AVAILABLE: { title: 'Votre cadeau est disponible', body: 'Bonne nouvelle : un cadeau vous attend. Présentez votre carte lors de votre prochaine visite.', delayDays: 0, service: true },
  PROMO: { title: 'Offre spéciale', body: 'Profitez de notre offre spéciale en ce moment.', delayDays: 0, service: false },
} as const;
export type AutomationKind = keyof typeof AUTOMATIONS;

interface Recipient { card_id: string; user_id: string; email: string; first_name: string | null; stamp_count?: number; threshold?: number; reward_label?: string; locale?: string; email_verified?: boolean }
/** Nettoie les espaces laisses par une variable vide (prenom facultatif) : « Bonjour , » devient « Bonjour, ». */
export const tidy = (s: string) => s.replace(/[ \t]+([,;.!?:])/g, '$1').replace(/[ \t]{2,}/g, ' ');

/**
 * Marketing d'un commerce. Regles :
 *  - seules les cartes DU commerce, avec consentement explicite (marketing_consent), de comptes actifs, sont ciblees ;
 *  - plafond d'envois par carte et par semaine (parametre `marketing.maxPerWeek`, 2 par defaut) ;
 *  - un e-mail commercial contient toujours un lien de desinscription en un clic ;
 *  - les notifications de service (cadeau disponible) sont separees des messages commerciaux.
 */
@Injectable()
export class MarketingService {
  private log = new Logger('marketing');
  constructor(
    @Inject(PrismaService) private prisma: PrismaService,
    @Inject(MailService) private mail: MailService,
    @Inject('CONFIG') private cfg: AppConfig,
    @Inject(OutboxService) private outbox: OutboxService,
    @Inject(RealtimeService) private realtime: RealtimeService,
  ) {}

  unsubscribeToken(cardId: string) { return hmac(this.cfg.appSecret, `unsub:${cardId}`).slice(0, 32); }
  checkUnsubscribe(cardId: string, token: string) { return safeEqual(this.unsubscribeToken(cardId), token); }
  unsubscribeUrl(cardId: string) { return `${this.cfg.publicBaseUrl}/desinscription?c=${cardId}&t=${this.unsubscribeToken(cardId)}`; }

  /** Destinataires d'un segment (consentement obligatoire sauf `service`). Requete parametree, bornee au commerce. */
  async recipients(merchantId: string, segment: Segment, p: SegmentParams = {}, service = false): Promise<Recipient[]> {
    const days = Math.min(Math.max(p.days ?? 30, 1), 365);
    const minVisits = Math.min(Math.max(p.minVisits ?? 3, 1), 100);
    const missing = Math.min(Math.max(p.missing ?? 2, 1), 10);
    const minDays = Math.min(Math.max(p.minDays ?? 0, 0), 730), maxDays = Math.min(Math.max(p.maxDays ?? 60, 1), 730);
    const consent = !service;
    const cardIds = (p.cardIds ?? []).filter((x) => /^[0-9a-f-]{36}$/i.test(x)).slice(0, 200);
    const emailOnly = !!p.emailOnly;
    return this.prisma.$queryRaw<Recipient[]>`
      WITH base AS (
        SELECT c.id AS card_id, c.user_id, u.email, u.first_name, c.created_at, c.stamp_count, p.threshold, p.reward_label, u.locale, (u.email_verified_at IS NOT NULL) AS email_verified,
          (SELECT max(o.created_at) FROM loyalty_operations o WHERE o.card_id = c.id) AS last_at,
          (SELECT count(*) FROM loyalty_operations o WHERE o.card_id = c.id AND o.type = 'PURCHASE' AND o.created_at > now() - interval '90 days'
             AND NOT EXISTS (SELECT 1 FROM loyalty_operations r WHERE r.reverses_operation_id = o.id)) AS visits90,
          EXISTS (SELECT 1 FROM rewards w WHERE w.card_id = c.id AND w.status = 'AVAILABLE') AS has_reward
        FROM loyalty_cards c JOIN users u ON u.id = c.user_id JOIN loyalty_programs p ON p.id = c.program_id
        WHERE c.merchant_id = ${merchantId}::uuid AND c.status = 'ACTIVE' AND u.status = 'ACTIVE'
          AND (${consent}::boolean = false OR c.marketing_consent = true)
          AND (${segment}::text <> 'CARDS' OR c.id = ANY(${cardIds}::uuid[]))
          AND (${emailOnly}::boolean = false OR u.email_verified_at IS NOT NULL)
      )
      SELECT card_id, user_id, email, first_name, stamp_count, threshold, reward_label, locale, email_verified FROM base WHERE
        ${segment}::text IN ('ALL', 'CARDS')
        OR (${segment}::text = 'NEW' AND created_at > now() - make_interval(days => (${days})::int))
        OR (${segment}::text = 'REGULAR' AND visits90 >= (${minVisits})::int)
        OR (${segment}::text = 'INACTIVE' AND coalesce(last_at, created_at) < now() - make_interval(days => (${days})::int))
        OR (${segment}::text = 'NEAR_REWARD' AND stamp_count > 0 AND stamp_count >= threshold - (${missing})::int)
        OR (${segment}::text = 'REWARD_AVAILABLE' AND has_reward)
        OR (${segment}::text = 'LAST_VISIT' AND last_at IS NOT NULL AND last_at <= now() - make_interval(days => (${minDays})::int) AND last_at > now() - make_interval(days => (${maxDays})::int))
      LIMIT 20000`;
  }

  private async maxPerWeek() {
    const s = await this.prisma.platformSetting.findUnique({ where: { key: 'marketing.maxPerWeek' } });
    const n = Number(s?.value);
    return Number.isFinite(n) && n >= 1 && n <= 14 ? n : 2;
  }
  private async underCap(cardId: string, cap: number) {
    const since = new Date(Date.now() - 7 * 86400_000);
    const [a, b] = await Promise.all([
      this.prisma.campaignDelivery.count({ where: { cardId, status: 'SENT', createdAt: { gte: since } } }),
      this.prisma.automationDelivery.count({ where: { cardId, createdAt: { gte: since }, automation: { kind: { not: 'REWARD_AVAILABLE' } } } }),
    ]);
    return a + b < cap;
  }

  /** Envoi a un destinataire : boite de reception (toujours) + e-mail si le canal est EMAIL. */
  private async deliverOne(merchant: { id: string; name: string; primaryColor: string }, r: Recipient, channel: Channel, title: string, body: string, kind: 'MARKETING' | 'SERVICE') {
    // Canaux : « Messagerie » (IN_APP), « E-mail » seul (EMAIL_ONLY), « E-mail + messagerie » (EMAIL). Aucun QR ni code de secours dans un e-mail.
    if (channel !== 'EMAIL_ONLY') {
      await this.prisma.inAppMessage.create({ data: { userId: r.user_id, merchantId: merchant.id, kind, title, body } });
      await this.outbox.enqueue(this.prisma, { room: Rooms.user(r.user_id), event: 'inbox.new', payload: { merchantId: merchant.id, title } });
    }
    if (channel === 'EMAIL' || channel === 'EMAIL_ONLY') {
      if (r.email_verified === false) return channel === 'EMAIL'; // adresse non verifiee : jamais d'e-mail ; la messagerie suffit (canal mixte)
      const res = await this.mail.deliver(r.email, {
        subject: `${merchant.name} : ${title}`, eyebrow: merchant.name, title, paragraphs: body.split(/\n+/).filter(Boolean), brandColor: merchant.primaryColor,
        cta: { label: 'Voir ma carte', url: `${this.cfg.publicBaseUrl}/mes-cartes/${r.card_id}` },
        footnote: kind === 'MARKETING' ? `Vous recevez ce message car vous avez accepté les communications de ${merchant.name}. Se désinscrire : ${this.unsubscribeUrl(r.card_id)}` : 'Message de service lié à votre carte de fidélité.',
      }, { marketing: true });
      // Quota d'e-mails atteint : le message reste remis dans la messagerie de la carte (aucune perte).
      if (res.error === 'QUOTA') return true;
      return res.sent || res.transport === 'dev';
    }
    return true;
  }

  /** Execute une campagne (verrou par mise a jour conditionnelle : jamais deux envois concurrents). */
  async sendCampaign(campaignId: string) {
    const claimed = await this.prisma.campaign.updateMany({ where: { id: campaignId, status: { in: ['SCHEDULED', 'DRAFT'] } }, data: { status: 'SENDING' } });
    if (claimed.count !== 1) return { sent: 0 };
    const c = await this.prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, include: { merchant: true } });
    if (c.merchant.status !== 'ACTIVE') {
      await this.prisma.campaign.update({ where: { id: c.id }, data: { status: 'CANCELLED' } });
      return { sent: 0 };
    }
    // Eligibilite recalculee JUSTE avant l'envoi (consentement, statut, adresse verifiee pour l'e-mail seul).
    const list = await this.recipients(c.merchantId, c.segment as Segment, { ...((c.segmentParams ?? {}) as SegmentParams), emailOnly: c.channel === 'EMAIL_ONLY' });
    const cap = await this.maxPerWeek();
    let sent = 0;
    for (const r of list) {
      const exists = await this.prisma.campaignDelivery.findUnique({ where: { campaignId_cardId: { campaignId: c.id, cardId: r.card_id } } });
      if (exists) continue;
      if (!(await this.underCap(r.card_id, cap))) { await this.prisma.campaignDelivery.create({ data: { campaignId: c.id, cardId: r.card_id, channel: c.channel, status: 'SKIPPED_FREQUENCY' } }); continue; }
      const vars = this.vars(c.merchant.name, r, c.endAt, c.merchant.timezone);
      const ok = await this.deliverOne(c.merchant, r, c.channel, tidy(fill(c.title, vars)), tidy(fill(c.body, vars)), 'MARKETING').catch(() => false);
      await this.prisma.campaignDelivery.create({ data: { campaignId: c.id, cardId: r.card_id, channel: c.channel, status: ok ? 'SENT' : 'FAILED' } });
      if (ok) sent++;
    }
    await this.prisma.campaign.update({ where: { id: c.id }, data: { status: 'SENT', sentAt: new Date(), recipients: sent } });
    this.realtime.kick();
    return { sent };
  }

  /** Variables controlees d'un message : toutes reelles. La date de fin vient uniquement de la campagne (jamais inventee). */
  vars(merchantName: string, r: Recipient, endAt: Date | null, tz: string) {
    const n = Math.max(0, (r.threshold ?? 0) - (r.stamp_count ?? 0));
    const loc = r.locale === 'ar' ? 'ar' : r.locale === 'en' ? 'en' : 'fr';
    const remaining = loc === 'ar' ? (n === 1 ? 'زيارة واحدة' : `${n} زيارات`) : loc === 'en' ? (n === 1 ? 'one visit' : `${n} visits`) : n === 1 ? 'un passage' : `${n} passages`;
    return { firstName: r.first_name ?? '', merchantName, remaining, reward: r.reward_label ?? '', endDate: endAt ? new Intl.DateTimeFormat(loc === 'ar' ? 'ar-TN' : loc === 'en' ? 'en-GB' : 'fr-FR', { dateStyle: 'long', timeZone: tz }).format(endAt) : '' };
  }

  /** Execute les automatisations actives (idempotent grace a la cle unique automation/carte/evenement). */
  async runAutomations() {
    const autos = await this.prisma.automation.findMany({ where: { enabled: true, merchant: { status: 'ACTIVE' } }, include: { merchant: true } });
    const cap = await this.maxPerWeek();
    let total = 0;
    for (const a of autos) {
      const def = AUTOMATIONS[a.kind as AutomationKind];
      if (!def) continue;
      if (a.kind === 'INACTIVE') continue; // traitement unique : la relance des inactifs est geree par InactivityService (un seul traitement, un seul historique)
      const rows = await this.candidates(a.merchantId, a.kind as AutomationKind, a.delayDays, a.updatedAt, def.service);
      for (const r of rows) {
        try {
          await this.prisma.automationDelivery.create({ data: { automationId: a.id, cardId: r.card_id, refKey: r.ref_key } });
        } catch { continue; } // deja envoye pour cet evenement
        if (!def.service && !(await this.underCap(r.card_id, cap))) continue;
        await this.deliverOne(a.merchant, r, a.channel, a.title, a.body, def.service ? 'SERVICE' : 'MARKETING').catch(() => undefined);
        total++;
      }
    }
    if (total) this.realtime.kick();
    return { sent: total };
  }

  private candidates(merchantId: string, kind: AutomationKind, delayDays: number, updatedAt: Date, service: boolean) {
    const d = Math.max(0, Math.min(delayDays, 365));
    return this.prisma.$queryRaw<(Recipient & { ref_key: string })[]>`
      SELECT c.id AS card_id, c.user_id, u.email, u.first_name,
        CASE ${kind}::text
          WHEN 'WELCOME' THEN 'welcome'
          WHEN 'INACTIVE' THEN 'inactive:' || to_char(coalesce((SELECT max(o.created_at) FROM loyalty_operations o WHERE o.card_id = c.id), c.created_at), 'YYYYMMDDHH24MISS')
          WHEN 'ONE_LEFT' THEN 'oneleft:' || (SELECT count(*) FROM rewards w WHERE w.card_id = c.id)
          WHEN 'REWARD_AVAILABLE' THEN 'reward:' || (SELECT min(w.id::text) FROM rewards w WHERE w.card_id = c.id AND w.status = 'AVAILABLE')
          ELSE 'promo:' || ${updatedAt.toISOString()}
        END AS ref_key
      FROM loyalty_cards c JOIN users u ON u.id = c.user_id JOIN loyalty_programs p ON p.id = c.program_id
      WHERE c.merchant_id = ${merchantId}::uuid AND c.status = 'ACTIVE' AND u.status = 'ACTIVE'
        AND (${service}::boolean OR c.marketing_consent = true)
        AND (
          (${kind}::text = 'WELCOME' AND c.created_at <= now() - make_interval(days => (${d})::int) AND c.created_at > now() - make_interval(days => (${d + 3})::int))
          OR (${kind}::text = 'INACTIVE' AND coalesce((SELECT max(o.created_at) FROM loyalty_operations o WHERE o.card_id = c.id), c.created_at) < now() - make_interval(days => (${d || 30})::int))
          OR (${kind}::text = 'ONE_LEFT' AND c.stamp_count = p.threshold - 1 AND p.threshold > 1)
          OR (${kind}::text = 'REWARD_AVAILABLE' AND EXISTS (SELECT 1 FROM rewards w WHERE w.card_id = c.id AND w.status = 'AVAILABLE'))
          OR (${kind}::text = 'PROMO')
        )
      LIMIT 5000`;
  }
}
