export interface AppConfig {
  nodeEnv: string;
  appSecret: string;
  publicBaseUrl: string;
  allowedOrigins: string[];
  cookieSecure: boolean;
  mailTransport: 'dev' | 'smtp';
  mailFrom: string;
  smtp: { host?: string; port: number; user?: string; pass?: string; secure?: boolean };
  /** DEV UNIQUEMENT : desactive les limitations de debit (jamais actif hors NODE_ENV=development). */
  devNoRateLimit: boolean;
  /** En-tete pose par le reverse proxy de confiance avec l IP reelle du visiteur (ex. x-client-ip). Vide = req.ip. */
  clientIpHeader?: string;
  sessionTtlHours: { CLIENT: number; PRO: number; ADMIN: number };
  /** Duree de validite des liens de definition / reinitialisation de mot de passe (minutes). */
  passwordTokenTtlMin: { RESET: number; SETUP: number };
  /** Plafonds d'envoi (forfait gratuit Brevo : 300 e-mails / jour). Le marketing s'arrete avant pour laisser passer les e-mails critiques. */
  mailDailyLimit: number;
  mailMarketingDailyLimit: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const nodeEnv = env.NODE_ENV ?? 'development';
  const appSecret = env.APP_SECRET ?? '';
  if (nodeEnv === 'production' && appSecret.length < 32) {
    throw new Error('APP_SECRET (>= 32 caracteres) est obligatoire en production');
  }
  if (nodeEnv === 'production' && (env.MAIL_TRANSPORT ?? 'dev') !== 'smtp' && env.ALLOW_DEV_MAIL !== 'true') {
    throw new Error('MAIL_TRANSPORT=smtp est obligatoire en production (les OTP ne doivent pas etre captures)');
  }
  if (env.DEV_NO_RATE_LIMIT === 'true' && nodeEnv !== 'development') {
    throw new Error('DEV_NO_RATE_LIMIT est interdit hors NODE_ENV=development');
  }
  const publicBaseUrl = (env.PUBLIC_BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
  return {
    nodeEnv,
    appSecret: appSecret || 'dev-only-secret-change-me-dev-only-secret',
    publicBaseUrl,
    allowedOrigins: (env.ALLOWED_ORIGINS ?? publicBaseUrl).split(',').map((s) => s.trim()).filter(Boolean),
    cookieSecure: env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : nodeEnv === 'production',
    mailTransport: (env.MAIL_TRANSPORT as 'dev' | 'smtp') ?? 'dev',
    mailFrom: env.MAIL_FROM ?? 'Carte et Cadeaux <no-reply@example.invalid>',
    smtp: { host: env.SMTP_HOST, port: Number(env.SMTP_PORT ?? 587), user: env.SMTP_USER, pass: env.SMTP_PASS,
            secure: env.SMTP_SECURE ? env.SMTP_SECURE === 'true' : undefined },
    devNoRateLimit: nodeEnv === 'development' && env.DEV_NO_RATE_LIMIT === 'true',
    clientIpHeader: env.CLIENT_IP_HEADER?.trim().toLowerCase() || undefined,
    // Durees de session : valeurs par defaut prudentes, a valider (docs/DECISIONS.md D-07).
    sessionTtlHours: { CLIENT: 24 * 30, PRO: 12, ADMIN: 2 },
    passwordTokenTtlMin: { RESET: 30, SETUP: 60 * 24 * 3 },
    mailDailyLimit: Number(env.MAIL_DAILY_LIMIT ?? 300),
    mailMarketingDailyLimit: Number(env.MAIL_MARKETING_DAILY_LIMIT ?? 200),
  };
}
