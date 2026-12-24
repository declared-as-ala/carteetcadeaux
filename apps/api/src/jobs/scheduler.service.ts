import { Inject, Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { AppConfig } from '../config';
import { PrismaService } from '../prisma.service';
import { BillingService } from '../billing/billing.service';
import { MarketingService } from '../marketing/marketing.service';
import { InactivityService } from '../marketing/inactivity.service';
import { RemindersService } from '../billing/reminders.service';
import { PaymentsService } from '../billing/payments.service';

/**
 * Taches periodiques. Chaque tache prend un verrou consultatif PostgreSQL : plusieurs instances de l'API ne
 * l'executent jamais en parallele. Desactive en test (les tests appellent les services directement).
 *  - chaque minute  : campagnes programmees arrivees a echeance ;
 *  - toutes les 10 min : automatisations marketing ;
 *  - toutes les heures : cycle de vie des abonnements (echeances, impayes, rappels) et purge des evenements de limitation.
 */
@Injectable()
export class SchedulerService implements OnApplicationBootstrap, OnModuleDestroy {
  private log = new Logger('jobs');
  private timers: NodeJS.Timeout[] = [];
  constructor(
    @Inject('CONFIG') private cfg: AppConfig,
    @Inject(PrismaService) private prisma: PrismaService,
    @Inject(BillingService) private billing: BillingService,
    @Inject(MarketingService) private mk: MarketingService,
    @Inject(InactivityService) private inactivity: InactivityService,
    @Inject(RemindersService) private reminders: RemindersService,
    @Inject(PaymentsService) private payments: PaymentsService,
  ) {}

  onApplicationBootstrap() {
    if (this.cfg.nodeEnv === 'test' || process.env.DISABLE_JOBS === 'true') return;
    this.every(60_000, 'campaigns', () => this.campaigns());
    this.every(10 * 60_000, 'automations', () => this.mk.runAutomations());
    // Relance des clients inactifs : desactivee par defaut par commerce ; aucune execution sans option activee.
    this.every(60 * 60_000, 'inactivity', () => this.inactivity.run());
    // Rappels avant expiration (service) et purge des justificatifs de paiement arrives au terme de leur duree de conservation.
    this.every(10 * 60_000, 'reminders', () => this.reminders.run());
    this.every(6 * 60 * 60_000, 'proof-purge', () => this.payments.purgeProofs());
    this.every(60 * 60_000, 'billing', async () => {
      const g = await this.prisma.platformSetting.findUnique({ where: { key: 'billing.graceDays' } });
      const grace = Number(g?.value);
      await this.billing.runLifecycle(new Date(), Number.isFinite(grace) && grace >= 0 && grace <= 90 ? grace : 15);
      await this.prisma.rateLimitEvent.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 2 * 86400_000) } } });
    });
  }
  onModuleDestroy() { this.timers.forEach(clearInterval); }

  private every(ms: number, name: string, fn: () => Promise<unknown>) {
    const run = async () => {
      try {
        const [{ locked }] = await this.prisma.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_lock(hashtext(${'job:' + name})) AS locked`;
        if (!locked) return;
        try { await fn(); } finally { await this.prisma.$queryRaw`SELECT pg_advisory_unlock(hashtext(${'job:' + name}))`; }
      } catch (e) { this.log.warn(`${name}: ${e instanceof Error ? e.message : 'erreur'}`); }
    };
    this.timers.push(setInterval(run, ms));
    setTimeout(run, 5_000 + Math.random() * 5_000);
  }

  private async campaigns() {
    const due = await this.prisma.campaign.findMany({ where: { status: 'SCHEDULED', scheduledAt: { lte: new Date() } }, select: { id: true }, take: 20 });
    for (const c of due) await this.mk.sendCampaign(c.id);
  }
}
