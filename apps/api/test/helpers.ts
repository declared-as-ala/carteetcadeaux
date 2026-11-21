import { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { createApp } from '../src/bootstrap';
import { loadConfig } from '../src/config';
import { MailService } from '../src/common/mail.service';
import { AuthService } from '../src/auth/auth.service';
import { totpCode } from '../src/common/crypto';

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
    loyalty_programs, merchants, sessions, otp_challenges, rate_limit_events, audit_logs, users RESTART IDENTITY CASCADE`);
  mail.captured.length = 0;
}

export async function clearOtpState() {
  await prisma.rateLimitEvent.deleteMany({});
  await prisma.otpChallenge.deleteMany({});
}

export interface Client { cookie: string; csrf: string; kind: string }

/** Connexion complete par OTP (mail capture) pour un espace donne. */
export async function login(email: string, space: 'client' | 'pro' | 'admin' = 'client', firstName?: string): Promise<Client> {
  await clearOtpState();
  await request(app.getHttpServer()).post('/v1/auth/otp/request').send({ email }).expect(202);
  const code = /(\d{6})/.exec(mail.lastTo(email.toLowerCase())!.text)![1];
  const r = await request(app.getHttpServer()).post('/v1/auth/otp/verify').send({ email, code, space, firstName }).expect(200);
  const cookie = (r.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('av_session='))!.split(';')[0];
  return { cookie, csrf: r.body.csrfToken, kind: r.body.kind };
}

export async function loginAdmin(email: string): Promise<Client> {
  const c = await login(email, 'admin');
  const enr = await api(c, 'post', '/v1/admin/mfa/enroll').expect(200);
  await api(c, 'post', '/v1/admin/mfa/verify').send({ code: totpCode(enr.body.secret) }).expect(200);
  return c;
}

export function api(c: Client | null, method: 'get' | 'post' | 'patch' | 'delete', url: string, idem?: string) {
  let r = request(app.getHttpServer())[method](url);
  if (c) r = r.set('Cookie', c.cookie).set('X-CSRF-Token', c.csrf);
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
