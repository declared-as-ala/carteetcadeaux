import { ArgumentsHost, Catch, ExceptionFilter, HttpException, INestApplication, Logger, Module } from '@nestjs/common';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppConfig, loadConfig } from './config';
import { AuditService } from './common/audit.service';
import { MailService } from './common/mail.service';
import { RateLimitService } from './common/rate-limit.service';
import { PrismaService } from './prisma.service';
import { AuthGuard } from './auth/auth.guard';
import { AuthService } from './auth/auth.service';
import { EngineService } from './loyalty/engine.service';
import { AdminController } from './http/admin.controller';
import { AuthController } from './http/auth.controller';
import { ClientController } from './http/client.controller';
import { ManagerController } from './http/manager.controller';
import { ProController } from './http/pro.controller';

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
    return res.status(500).json({ code: 'ERREUR_INTERNE', message: 'Une erreur est survenue.' });
  }
}

export function buildModule(cfg: AppConfig) {
  @Module({
    controllers: [AuthController, ClientController, ProController, ManagerController, AdminController],
    providers: [
      { provide: 'CONFIG', useValue: cfg },
      PrismaService, MailService, RateLimitService, AuditService, AuthService, EngineService, AuthGuard,
      { provide: APP_GUARD, useExisting: AuthGuard },
    ],
    exports: [PrismaService, MailService, AuthService],
  })
  class AppModule {}
  return AppModule;
}

export async function createApp(cfg: AppConfig = loadConfig()): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(buildModule(cfg), { logger: cfg.nodeEnv === 'test' ? false : ['error', 'warn', 'log'] });
  app.set('trust proxy', 1); // derriere le reverse proxy TLS
  app.disable('x-powered-by');
  app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } } }));
  app.use(cookieParser());
  // CORS restrictif : l'interface passe par le meme domaine ; seules les origines listees sont acceptees.
  app.enableCors({ origin: cfg.allowedOrigins, credentials: true, methods: ['GET', 'POST', 'PATCH', 'DELETE'], allowedHeaders: ['Content-Type', 'X-CSRF-Token', 'Idempotency-Key'] });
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
    const doc = SwaggerModule.createDocument(app, new DocumentBuilder().setTitle('Art Vision Fidélité API').setVersion('1.0').addCookieAuth('av_session').build());
    SwaggerModule.setup('docs', app, doc);
  }
  return app;
}

export type { INestApplication };
