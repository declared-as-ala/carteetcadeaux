import { Inject, Injectable, Logger } from '@nestjs/common';
import { AppConfig } from '../config';
import { MailService } from '../common/mail.service';
import { PrismaService } from '../prisma.service';
import { TemplatesService } from '../marketing/templates.service';
import { PaymentsService } from './payments.service';
import { fmtEnd } from './billing.service';
import { payMessage, waContact, waUrl } from '../common/whatsapp';

const WINDOW_MS = 12 * 3600_000; // un rappel dont la date est deja passee depuis plus de 12 h est abandonne (jamais envoye en retard)
const DAY = 86400_000;

/**
 * Rappels avant expiration (messages de SERVICE, jamais du marketing) : delais configurables (`reminders.trialDays`, `reminders.paidDays`),
 * valeurs de depart 2 j et 1 j avant la fin de l'essai, 7 j et 1 j avant la fin d'une periode payee. Deduplication par abonnement,
 * delai, echeance et canal ; l'etat du contrat est relu juste avant l'envoi ; un paiement, une prolongation ou un mois de parrainage
 * changent la date d'echeance, donc rendent les anciens rappels caducs et replanifient les suivants.
 */
@Injectable()
export class RemindersService {
  private log = new Logger('reminders');
  constructor(
    @Inject(PrismaService) private prisma: PrismaService,
    @Inject(MailService) private mail: MailService,
    @Inject(TemplatesService) private tpl: TemplatesService,
    @Inject(PaymentsService) private payments: PaymentsService,
    @Inject('CONFIG') private cfg: AppConfig,
  ) {}

  private async offsets(key: string, fallback: number[]) {
    const s = await this.prisma.platformSetting.findUnique({ where: { key } });
    const list = String(s?.value ?? '').split(/[,;\s]+/).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 60);
    return list.length ? [...new Set(list)].sort((a, b) => b - a) : fallback;
  }

  async run(now = new Date()) {
    const [trialOff, paidOff] = [await this.offsets('reminders.trialDays', [2, 1]), await this.offsets('reminders.paidDays', [7, 1])];
    const subs = await this.prisma.subscription.findMany({
      where: { OR: [{ status: 'TRIAL', trialEndsAt: { gt: now } }, { status: 'ACTIVE', endAt: { gt: now } }], merchant: { isDemo: false, status: { not: 'CLOSED' } } },
      select: { id: true, merchantId: true, status: true, trialEndsAt: true, endAt: true },
    });
    let sent = 0;
    for (const s of subs) {
      const trial = s.status === 'TRIAL';
      const expiry = trial ? s.trialEndsAt! : s.endAt!;
      for (const off of trial ? trialOff : paidOff) {
        const at = expiry.getTime() - off * DAY;
        if (at > now.getTime() || now.getTime() - at > WINDOW_MS) continue;
        for (const channel of ['EMAIL', 'APP'] as const) {
          const claim = await this.prisma.subscriptionReminder.createMany({ data: [{ subscriptionId: s.id, kind: trial ? 'TRIAL' : 'PAID', offsetDays: off, dueKey: expiry.toISOString(), channel }], skipDuplicates: true });
          if (claim.count !== 1) continue;
          const ok = await this.deliver(s.id, expiry, trial, off, channel).catch((e) => { this.log.warn(`rappel: ${e instanceof Error ? e.message : 'erreur'}`); return 'ERROR'; });
          if (ok !== 'SENT') await this.prisma.subscriptionReminder.updateMany({ where: { subscriptionId: s.id, kind: trial ? 'TRIAL' : 'PAID', offsetDays: off, dueKey: expiry.toISOString(), channel }, data: { status: ok } });
          else sent++;
        }
      }
    }
    return { sent };
  }

  /** Relit le contrat juste avant l'envoi : echeance modifiee, contrat clos ou rappel devenu inutile => abandon. */
  private async deliver(subscriptionId: string, expectedExpiry: Date, trial: boolean, off: number, channel: 'EMAIL' | 'APP') {
    const s = await this.prisma.subscription.findUnique({ where: { id: subscriptionId }, include: { merchant: { select: { id: true, name: true, timezone: true, country: true, memberships: { where: { role: 'MANAGER', status: 'ACTIVE' }, select: { user: { select: { id: true, email: true, locale: true } } } } } } } });
    if (!s) return 'SKIPPED';
    const expiry = trial ? s.trialEndsAt : s.endAt;
    if (!expiry || expiry.getTime() !== expectedExpiry.getTime() || !['TRIAL', 'ACTIVE'].includes(s.status) || (trial && s.status !== 'TRIAL')) return 'SKIPPED';
    const verifying = (await this.prisma.paymentIntent.count({ where: { subscriptionId, status: 'SUBMITTED', periodNo: s.paidPeriods + 1 } })) > 0;
    const tz = s.merchant.timezone;
    const end = fmtEnd(expiry, tz);
    const wa = await waContact(this.prisma);
    for (const m of s.merchant.memberships) {
      const lang = (['fr', 'en', 'ar'].includes(m.user.locale) ? m.user.locale : 'fr') as 'fr' | 'en' | 'ar';
      const content = await this.tpl.content(trial ? 'TRIAL_REMINDER' : 'PAID_REMINDER', lang, { merchantName: s.merchant.name, endDate: end, whatsapp: wa.display });
      const body = verifying
        ? ({ fr: `Votre règlement est en cours de vérification : inutile de payer une seconde fois. Fin des droits actuels : ${end}.`, en: `Your payment is being verified: no need to pay again. Current access ends on ${end}.`, ar: `دفعتك قيد التحقق: لا حاجة للدفع مرة ثانية. ينتهي الاشتراك الحالي في ${end}.` })[lang]
        : content.paragraphs.join('\n');
      if (channel === 'APP') {
        await this.prisma.inAppMessage.create({ data: { userId: m.user.id, merchantId: s.merchantId, kind: 'SERVICE', title: content.title, body } });
      } else {
        const r = await this.mail.deliver(m.user.email, { ...content, paragraphs: verifying ? [body] : content.paragraphs, eyebrow: 'Abonnement', facts: [[({ fr: 'Commerce', en: 'Business', ar: 'المحل' })[lang], s.merchant.name], [({ fr: 'Fin', en: 'Ends', ar: 'ينتهي' })[lang], end]],
          cta: { label: ({ fr: 'Contacter l’équipe sur WhatsApp', en: 'Contact the team on WhatsApp', ar: 'التواصل مع الفريق عبر واتساب' })[lang], url: waUrl(wa.digits, payMessage(lang, { months: s.periodMonths, country: s.merchant.country })) },
          footnote: ({ fr: 'Message de service lié à votre abonnement. Aucun paiement ne s’effectue sur le site ; aucun prélèvement automatique.', en: 'Service message about your subscription. No payment is made on the website; no automatic charge.', ar: 'رسالة خدمة متعلقة باشتراكك. لا يتم أي دفع على الموقع؛ لا اقتطاع تلقائي.' })[lang] });
        if (!r.sent && r.transport !== 'dev') return 'FAILED';
      }
    }
    void off;
    return 'SENT';
  }
}
