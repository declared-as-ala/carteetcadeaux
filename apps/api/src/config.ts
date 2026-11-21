export interface AppConfig {
  nodeEnv: string;
  appSecret: string;
  publicBaseUrl: string;
  allowedOrigins: string[];
  cookieSecure: boolean;
  mailTransport: 'dev' | 'smtp';
  mailFrom: string;
  smtp: { host?: string; port: number; user?: string; pass?: string };
  /** DEV UNIQUEMENT : accepte 123456 comme OTP et comme code MFA. Jamais actif hors NODE_ENV=development. */
  devAuthBypass: boolean;
  sessionTtlHours: { CLIENT: number; PRO: number; ADMIN: number };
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
  if (env.DEV_AUTH_BYPASS === 'true' && nodeEnv !== 'development') {
    throw new Error('DEV_AUTH_BYPASS est interdit hors NODE_ENV=development');
  }
  const publicBaseUrl = (env.PUBLIC_BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
  return {
    nodeEnv,
    appSecret: appSecret || 'dev-only-secret-change-me-dev-only-secret',
    publicBaseUrl,
    allowedOrigins: (env.ALLOWED_ORIGINS ?? publicBaseUrl).split(',').map((s) => s.trim()).filter(Boolean),
    cookieSecure: env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : nodeEnv === 'production',
    mailTransport: (env.MAIL_TRANSPORT as 'dev' | 'smtp') ?? 'dev',
    mailFrom: env.MAIL_FROM ?? 'Art Vision <no-reply@example.invalid>',
    smtp: { host: env.SMTP_HOST, port: Number(env.SMTP_PORT ?? 587), user: env.SMTP_USER, pass: env.SMTP_PASS },
    devAuthBypass: nodeEnv === 'development' && env.DEV_AUTH_BYPASS === 'true',
    // Durees de session : valeurs par defaut prudentes, a valider (docs/DECISIONS.md D-07).
    sessionTtlHours: { CLIENT: 24 * 30, PRO: 12, ADMIN: 2 },
  };
}
