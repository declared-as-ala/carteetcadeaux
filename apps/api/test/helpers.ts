import { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { createApp } from '../src/bootstrap';
import { loadConfig } from '../src/config';
import { MailService } from '../src/common/mail.service';
import { AuthService } from '../src/auth/auth.service';

export const prisma = new PrismaClient();
export let app: NestExpressApplication;
export let mail: MailService;
export let auth: AuthService;

export async function startApp() {
  app = await createApp(loadConfig({ ...process.env, NODE_ENV: 'test', MAIL_TRANSPORT: 'dev' }));
  await app.init();
  mail = app.get(MailService);
  auth = app.get(AuthService);
}
export async function stopApp() { await app.close(); await prisma.$disconnect(); }

export async function resetDb() {
  // TRUNCATE contourne les triggers de ligne (journal immuable) : reserve aux tests.
  await prisma.$executeRawUnsafe(`TRUNCATE rewards, loyalty_operations, idempotency_requests, loyalty_cards, merchant_memberships, invitations,
    loyalty_programs, merchants, sessions, password_tokens, realtime_outbox, rate_limit_events, audit_logs, users,
    plans, platform_settings, contact_messages, data_requests, email_templates, inactivity_reminders, inactivity_deliveries, promo_redemptions, promo_codes, legal_documents, payment_intents, referral_credits, referrals, subscription_reminders RESTART IDENTITY CASCADE`);
  mail.captured.length = 0;
}

export async function clearRateState() {
  await prisma.rateLimitEvent.deleteMany({});
}

export interface Client { cookie: string; csrf: string; kind: string }

export const TEST_PASSWORD = 'Test-Passw0rd-xyz!';

/** Connexion par e-mail + mot de passe : cree le compte de test (mot de passe connu) s'il n'existe pas encore. */
export async function login(email: string, space: 'client' | 'pro' | 'admin' = 'client', firstName?: string): Promise<Client> {
  await clearRateState();
  const normalized = email.trim().toLowerCase();
  let u = await prisma.user.findUnique({ where: { normalizedEmail: normalized } });
  if (!u) u = await prisma.user.create({ data: { email: email.trim(), normalizedEmail: normalized, firstName: firstName ?? null, emailVerifiedAt: new Date() } });
  if (!u.passwordHash) await auth._setPasswordForTests(u.id, TEST_PASSWORD);
  const r = await request(app.getHttpServer()).post('/v1/auth/login').send({ email, password: TEST_PASSWORD, space });
  if (r.status !== 200) throw new Error(`login ${email} -> ${r.status} ${JSON.stringify(r.body)}`);
  const cookie = (r.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('av_session'))!.split(';')[0];
  return { cookie, csrf: r.body.csrfToken, kind: r.body.kind };
}

export const loginAdmin = (email: string) => login(email, 'admin');

export function api(c: Client | null, method: 'get' | 'post' | 'put' | 'patch' | 'delete', url: string, idem?: string) {
  let r = request(app.getHttpServer())[method](url);
  if (c) r = r.set('Cookie', c.cookie).set('X-CSRF-Token', c.csrf).set('X-Space', c.kind.toLowerCase());
  if (idem) r = r.set('Idempotency-Key', idem);
  return r;
}

let n = 0;
export const key = () => `test-key-${Date.now()}-${++n}-${Math.random().toString(36).slice(2, 8)}`;

export interface World {
  A: { id: string; slug: string }; B: { id: string; slug: string };
  staffA: Client; managerA: Client; staffB: Client; managerB: Client;
  staffAUserId: string;
}

export async function mkMerchant(slug: string, status: 'ACTIVE' | 'PREPARATION' = 'ACTIVE', threshold = 10) {
  return prisma.merchant.create({ data: {
    slug, name: `Commerce ${slug}`, status, offerText: 'Dix achats = un cadeau', termsText: 'Conditions de test',
    program: { create: { threshold, rewardLabel: 'Un cadeau', eligibilityText: 'Achat payé', activatedAt: status === 'ACTIVE' ? new Date() : null } },
  } });
}
export async function mkMember(merchantId: string, email: string, role: 'STAFF' | 'MANAGER') {
  const u = await prisma.user.upsert({ where: { normalizedEmail: email }, update: {}, create: { email, normalizedEmail: email, emailVerifiedAt: new Date(), firstName: email.split('@')[0] } });
  await prisma.membership.upsert({ where: { merchantId_userId: { merchantId, userId: u.id } }, update: { status: 'ACTIVE', role }, create: { merchantId, userId: u.id, role } });
  return u;
}

export async function world(): Promise<World> {
  await resetDb();
  const A = await mkMerchant('shop-a'); const B = await mkMerchant('shop-b');
  const sa = await mkMember(A.id, 'staff-a@t.test', 'STAFF'); await mkMember(A.id, 'manager-a@t.test', 'MANAGER');
  await mkMember(B.id, 'staff-b@t.test', 'STAFF'); await mkMember(B.id, 'manager-b@t.test', 'MANAGER');
  return {
    A: { id: A.id, slug: A.slug }, B: { id: B.id, slug: B.slug }, staffAUserId: sa.id,
    staffA: await login('staff-a@t.test', 'pro'), managerA: await login('manager-a@t.test', 'pro'),
    staffB: await login('staff-b@t.test', 'pro'), managerB: await login('manager-b@t.test', 'pro'),
  };
}

/** Un client rejoint un commerce ; renvoie la session client et la carte (avec jetons lus en base pour les tests). */
export async function joinCard(email: string, slug: string, firstName = 'Alaa') {
  const c = await login(email, 'client', firstName);
  const j = await api(c, 'post', '/v1/me/cards/join').send({ slug }).expect(200);
  const card = await prisma.loyaltyCard.findUniqueOrThrow({ where: { id: j.body.cardId } });
  return { client: c, card, join: j.body };
}

export function buy(staff: Client, cardId: string, k = key()) {
  return api(staff, 'post', `/v1/pro/cards/${cardId}/purchases`, k);
}
