import { ArgumentsHost, Catch, ExceptionFilter, HttpException, INestApplication, Logger, Module } from '@nestjs/common';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { SwaggerModule } from '@nestjs/swagger';
import { buildOpenApi } from './openapi';
import cookieParser from 'cookie-parser';
import { json, raw } from 'express';
import helmet from 'helmet';
import { AppConfig, loadConfig } from './config';
import { AuditService } from './common/audit.service';
import { MailService } from './common/mail.service';
import { RateLimitService } from './common/rate-limit.service';
import { PrismaService } from './prisma.service';
import { OutboxService } from './realtime/outbox.service';
import { RealtimeService } from './realtime/realtime.service';
import { AuthGuard } from './auth/auth.guard';
import { AuthService } from './auth/auth.service';
import { EngineService } from './loyalty/engine.service';
import { AdminController } from './http/admin.controller';
import { AuthController } from './http/auth.controller';
import { ClientController } from './http/client.controller';
import { ManagerController } from './http/manager.controller';
import { ProController } from './http/pro.controller';
import { BillingController } from './http/billing.controller';
import { SupportController } from './http/support.controller';
import { DesignController } from './http/design.controller';
import { MarketingController } from './http/marketing.controller';
import { InsightsController } from './http/insights.controller';
import { PublicController } from './http/public.controller';
import { PrintController } from './http/print.controller';
import { CommsController } from './http/comms.controller';
import { CommerceController } from './http/commerce.controller';
import { TemplatesService } from './marketing/templates.service';
import { InactivityService } from './marketing/inactivity.service';
import { PromoService } from './billing/promo.service';
import { PaymentsController } from './http/payments.controller';
import { PaymentsService } from './billing/payments.service';
import { ReferralService } from './billing/referral.service';
import { RemindersService } from './billing/reminders.service';
import { BillingService } from './billing/billing.service';
import { MarketingService } from './marketing/marketing.service';
import { SchedulerService } from './jobs/scheduler.service';

@Catch()
class AllExceptions implements ExceptionFilter {
  private log = new Logger('http');
  catch(e: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    if (e instanceof HttpException) {
      const body = e.getResponse();
      return res.status(e.getStatus()).json(typeof body === 'string' ? { code: 'ERREUR', message: body } : body);
    }
    // Aucune donnee utilisateur dans les logs : uniquement le type et le message technique.
    this.log.error(e instanceof Error ? `${e.name}: ${e.message}` : 'erreur inconnue');
    if (process.env.DEBUG_ERRORS === 'true') console.error(e); // diagnostic local uniquement
    return res.status(500).json({ code: 'ERREUR_INTERNE', message: 'Une erreur est survenue.' });
  }
}

export function buildModule(cfg: AppConfig) {
  @Module({
    controllers: [AuthController, ClientController, ProController, ManagerController, AdminController, BillingController, SupportController, DesignController, MarketingController, InsightsController, PublicController, PrintController, CommsController, CommerceController, PaymentsController],
    providers: [
      { provide: 'CONFIG', useValue: cfg },
      PrismaService, MailService, RateLimitService, AuditService, AuthService, OutboxService, RealtimeService, EngineService, AuthGuard,
      BillingService, MarketingService, SchedulerService, TemplatesService, InactivityService, PromoService, PaymentsService, ReferralService, RemindersService,
      { provide: APP_GUARD, useExisting: AuthGuard },
    ],
    exports: [PrismaService, MailService, AuthService, RealtimeService, BillingService, MarketingService],
  })
  class AppModule {}
  return AppModule;
}

export async function createApp(cfg: AppConfig = loadConfig()): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(buildModule(cfg), { logger: cfg.nodeEnv === 'test' ? false : ['error', 'warn', 'log'] });
  app.get(RealtimeService).attach(app.getHttpServer()); // Socket.IO sur le meme serveur HTTP (chemin /socket.io)
  app.set('trust proxy', 1); // derriere le reverse proxy TLS
  app.disable('x-powered-by');
  app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } } }));
  app.use(cookieParser());
  // Upload de logo : corps binaire brut, types limites, 512 Ko.
  app.use('/v1/admin/merchants', raw({ type: ['image/png', 'image/jpeg', 'image/webp'], limit: '512kb' }));
  // Images du gerant (logo, icone de tampon, fond, visuel de campagne) : memes limites.
  app.use(['/v1/manager/logo', '/v1/manager/assets'], raw({ type: ['image/png', 'image/jpeg', 'image/webp'], limit: '512kb' }));
  // Pieces jointes du support (base64 dans du JSON, 3 x 2 Mo max) : limite elargie UNIQUEMENT sur ces routes.
  // (enveloppe anonyme : Nest n'enregistre pas son parseur JSON global s'il trouve deja un middleware nomme jsonParser)
  const bigJson = json({ limit: '9mb' });
  app.use(['/v1/pro/support', '/v1/admin/support', '/v1/admin/print', '/v1/manager/payment-intents'], (req: any, res: any, next: any) => bigJson(req, res, next));
  // CORS restrictif : l'interface passe par le meme domaine ; seules les origines listees sont acceptees.
  app.enableCors({ origin: cfg.allowedOrigins, credentials: true, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], allowedHeaders: ['Content-Type', 'X-CSRF-Token', 'Idempotency-Key', 'X-Space'] });
  // Defense CSRF complementaire : une ecriture avec en-tete Origin etranger est refusee.
  app.use((req: any, res: any, next: any) => {
    const origin = req.headers.origin as string | undefined;
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && origin && !cfg.allowedOrigins.includes(origin)) {
      return res.status(403).json({ code: 'ORIGINE_REFUSEE', message: 'Origine non autorisée.' });
    }
    next();
  });
  app.useGlobalFilters(new AllExceptions());
  if (cfg.nodeEnv !== 'production') {
    // Specification maintenue dans src/openapi.ts (couverture verifiee par test/openapi.test.ts).
    SwaggerModule.setup('docs', app, buildOpenApi() as never);
  }
  return app;
}

export type { INestApplication };
