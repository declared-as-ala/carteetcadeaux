import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { app, api, buy, clearRateState, joinCard, key, login, mail, mkMember, mkMerchant, prisma, startApp, stopApp, world, World, TEST_PASSWORD } from './helpers';
import { BillingService } from '../src/billing/billing.service';
import { MarketingService } from '../src/marketing/marketing.service';
import { generatePassword } from '../src/http/admin.controller';
import request from 'supertest';

beforeAll(startApp);
afterAll(stopApp);

const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000' + '1f15c4890000000d49444154789c636000010000050001a5f645400000000049454e44ae426082', 'hex');
const raw = () => request(app.getHttpServer());

async function adminSession() { await prisma.user.upsert({ where: { normalizedEmail: 'root@cc.test' }, update: { isPlatformAdmin: true }, create: { email: 'root@cc.test', normalizedEmail: 'root@cc.test', isPlatformAdmin: true, emailVerifiedAt: new Date() } }); return login('root@cc.test', 'admin'); }

describe('Phase 1 — commerces, slug et accès du gérant', () => {
  let w: World;
  beforeEach(async () => { w = await world(); });

  it('création avec accès gérant direct : connexion immédiate, mot de passe temporaire imposé côté serveur', async () => {
    const admin = await adminSession();
    const tmp = generatePassword();
    expect(tmp).toHaveLength(16);
    const r = await api(admin, 'post', '/v1/admin/merchants').send({ slug: 'cafe-neuf', name: 'Café Neuf', offerText: 'Dix cafés', termsText: 'Conditions', rewardLabel: 'Un café', eligibilityText: 'Un café payé', country: 'TN', city: 'Tunis', category: 'cafe',
      manager: { firstName: 'Sami', lastName: 'Ben Ali', email: 'sami@neuf.test', phone: '+216 20 000 000', password: tmp } }).expect(201);
    expect(r.body.managerCreated).toBe(true);
    const u = await prisma.user.findUniqueOrThrow({ where: { normalizedEmail: 'sami@neuf.test' } });
    expect(u.passwordHash).not.toContain(tmp); expect(u.mustChangePassword).toBe(true);
    await clearRateState();
    const lg = await raw().post('/v1/auth/login').send({ email: 'sami@neuf.test', password: tmp, space: 'pro' }).expect(200);
    expect(lg.body.mustChangePassword).toBe(true);
    const c = { cookie: (lg.headers['set-cookie'] as unknown as string[])[0].split(';')[0], csrf: lg.body.csrfToken, kind: 'PRO' };
    expect((await api(c, 'get', '/v1/manager/stats')).body.code).toBe('CHANGEMENT_MOT_DE_PASSE_REQUIS');
    expect((await api(c, 'get', '/v1/me')).status).toBe(200);
    await api(c, 'post', '/v1/auth/password/change').send({ currentPassword: tmp, newPassword: 'Nouveau-Mot-De-Passe-42' }).expect(200);
    expect((await api(c, 'get', '/v1/manager/stats')).status).toBe(200);
    // Un abonnement « en préparation » est créé avec le commerce.
    expect((await prisma.subscription.findFirstOrThrow({ where: { merchantId: r.body.id } })).status).toBe('PREPARATION');
  });

  it('slug : disponibilité, changement et ancienne URL (QR imprimés) toujours valide', async () => {
    const admin = await adminSession();
    expect((await api(admin, 'get', '/v1/admin/slug-check?slug=shop-a')).body.available).toBe(false);
    expect((await api(admin, 'get', '/v1/admin/slug-check?slug=admin')).body.reason).toBe('RESERVE');
    expect((await api(admin, 'get', '/v1/admin/slug-check?slug=libre-ici')).body.available).toBe(true);
    await api(admin, 'patch', `/v1/admin/merchants/${w.A.id}`).send({ slug: 'shop-a-new' }).expect(200);
    const pub = await raw().get('/v1/public/merchants/shop-a').expect(200);
    expect(pub.body.slug).toBe('shop-a-new'); expect(pub.body.movedFrom).toBe('shop-a');
    const { join } = await joinCard('old-qr@c.test', 'shop-a');
    expect(join.created).toBe(true);
    expect((await api(admin, 'get', '/v1/admin/slug-check?slug=shop-a')).body.reason).toBe('ANCIEN_SLUG');
  });

  it('un client connecté ajoute la carte d’un second commerce sans doublon', async () => {
    const { client } = await joinCard('multi@c.test', w.A.slug);
    const j1 = await api(client, 'post', '/v1/me/cards/join').send({ slug: w.B.slug }).expect(200);
    const j2 = await api(client, 'post', '/v1/me/cards/join').send({ slug: w.B.slug }).expect(200);
    expect(j1.body.created).toBe(true); expect(j2.body.created).toBe(false); expect(j2.body.cardId).toBe(j1.body.cardId);
    expect((await api(client, 'get', '/v1/me/cards')).body).toHaveLength(2);
  });

  it('liste paginée, filtres, notes privées, duplication sans clients, archivage confirmé', async () => {
    const admin = await adminSession();
    const page = await api(admin, 'get', '/v1/admin/merchants?page=1&pageSize=5&q=shop').expect(200);
    expect(page.body.total).toBe(2);
    await api(admin, 'post', `/v1/admin/merchants/${w.A.id}/notes`).send({ body: 'Rappeler lundi' }).expect(201);
    expect((await api(admin, 'get', `/v1/admin/merchants/${w.A.id}/notes`)).body[0].body).toBe('Rappeler lundi');
    await joinCard('dup@c.test', w.A.slug);
    const d = await api(admin, 'post', `/v1/admin/merchants/${w.A.id}/duplicate`).send({ name: 'Copie', slug: 'shop-copie' }).expect(201);
    expect(await prisma.loyaltyCard.count({ where: { merchantId: d.body.id } })).toBe(0);
    expect(await prisma.membership.count({ where: { merchantId: d.body.id } })).toBe(0);
    expect((await api(admin, 'post', `/v1/admin/merchants/${w.A.id}/archive`).send({ archived: true, confirmName: 'x' })).status).toBe(400);
    expect((await api(admin, 'post', `/v1/admin/merchants/${w.A.id}/archive`).send({ archived: true, confirmName: 'Commerce shop-a' })).body.code).toBe('COMMERCE_ACTIF');
  });
});

describe('Phase 2 — sécurité', () => {
  let w: World;
  beforeEach(async () => { w = await world(); });

  it('la 2FA n’existe plus ; un lien de vérification d’e-mail ne permet pas de changer le mot de passe', async () => {
    const admin = await adminSession();
    expect((await api(admin, 'post', '/v1/admin/2fa/setup')).status).toBe(404);
    const { client } = await joinCard('verif@c.test', w.A.slug);
    await prisma.user.update({ where: { normalizedEmail: 'verif@c.test' }, data: { emailVerifiedAt: null } });
    await api(client, 'post', '/v1/me/email/send-verification').expect(200);
    const token = /token=([\w-]+)/.exec(mail.lastTo('verif@c.test')!.text)![1];
    expect((await raw().post('/v1/auth/password/reset').send({ token, password: 'Autre-Mot-De-Passe-9' })).body.code).toBe('LIEN_INVALIDE');
    await raw().post('/v1/auth/email/verify').send({ token }).expect(200);
    expect((await raw().post('/v1/auth/email/verify').send({ token })).status).toBe(400); // usage unique
  });

  it('sessions : liste et révocation des autres appareils', async () => {
    const a = await login('staff-a@t.test', 'pro');
    const list = await api(a, 'get', '/v1/me/sessions').expect(200);
    expect(list.body.some((s: { current: boolean }) => s.current)).toBe(true);
    const r = await api(a, 'post', '/v1/me/sessions/revoke-others').expect(200);
    expect(r.body.revoked).toBeGreaterThanOrEqual(1);
    expect((await api(w.staffA, 'get', '/v1/me')).status).toBe(401);
  });

  it('alerte anti-fraude sur volume anormal sans bloquer l’opération', async () => {
    const { card } = await joinCard('fraude@c.test', w.A.slug);
    for (let i = 0; i < 4; i++) await buy(w.staffA, card.id).expect(200);
    await new Promise((r) => setTimeout(r, 400));
    expect(await prisma.auditLog.count({ where: { action: 'alert.card_velocity', targetId: card.id } })).toBe(1);
  });

  it('rôles : un salarié n’accède ni au design, ni au marketing, ni aux statistiques', async () => {
    for (const u of ['/v1/manager/design', '/v1/manager/campaigns', '/v1/manager/insights/summary', '/v1/manager/coupons', '/v1/manager/subscription']) {
      expect((await api(w.staffA, 'get', u)).status).toBe(403);
    }
    const { client } = await joinCard('cli@c.test', w.A.slug);
    expect((await api(client, 'get', '/v1/pro/support/tickets')).status).toBe(403);
    expect((await api(w.managerA, 'get', '/v1/admin/dashboard')).status).toBe(403);
  });
});

describe('Phase 3 — abonnements, tableau de bord et support', () => {
  let w: World;
  beforeEach(async () => { w = await world(); });

  it('essai -> paiement manuel -> actif + facture payée ; encaissé séparé par devise', async () => {
    const admin = await adminSession();
    await prisma.merchant.update({ where: { id: w.A.id }, data: { country: 'TN' } }); // offre TND = commerce facture en Tunisie
    const plan = await api(admin, 'post', '/v1/admin/plans').send({ code: 'essentiel-tnd', name: 'Essentiel', interval: 'MONTHLY', priceCents: 39000, currency: 'TND', trialDays: 14, features: ['Cartes illimitées'] }).expect(201);
    const sub = await api(admin, 'post', `/v1/admin/merchants/${w.A.id}/subscriptions`).send({ planId: plan.body.id, status: 'TRIAL' }).expect(201);
    expect(sub.body.currency).toBe('TND');
    expect((await api(admin, 'post', `/v1/admin/merchants/${w.A.id}/subscriptions`).send({ status: 'TRIAL' })).status).toBe(409);
    const today = new Date().toISOString().slice(0, 10);
    await api(admin, 'post', `/v1/admin/subscriptions/${sub.body.id}/payments`).send({ amountCents: 39000, method: 'TRANSFER', paidAt: today, reference: 'VIR-1' }).expect(201);
    const s = await prisma.subscription.findUniqueOrThrow({ where: { id: sub.body.id }, include: { invoices: true } });
    expect(s.status).toBe('ACTIVE'); expect(s.invoices[0].status).toBe('PAID'); expect(s.invoices[0].number).toMatch(/^CC-\d{4}-00001$/);
    const dash = await api(admin, 'get', `/v1/admin/dashboard?from=${today}&to=${today}`).expect(200);
    expect(dash.body.revenue.collected).toEqual([{ currency: 'TND', cents: 39000, payments: 1 }]);
    expect(dash.body.revenue.mrrEstimated).toEqual([{ currency: 'TND', cents: 39000 }]);
    const csv = await api(admin, 'get', '/v1/admin/exports/payments.csv').expect(200);
    expect(csv.text).toContain('39.000');
    expect((await api(w.managerA, 'get', '/v1/manager/subscription')).body.subscription.status).toBe('ACTIVE');
    expect((await api(w.managerB, 'get', `/v1/billing/invoices/${s.invoices[0].id}/print`)).status).toBe(404); // autre commerce
    expect((await api(w.managerA, 'get', `/v1/billing/invoices/${s.invoices[0].id}/print`)).status).toBe(200);
  });

  it('cycle de vie : essai échu -> attente de paiement ; transition interdite refusée ; la suspension ne touche pas aux soldes', async () => {
    const admin = await adminSession();
    const { card } = await joinCard('solde@c.test', w.A.slug);
    await buy(w.staffA, card.id).expect(200);
    const billing = app.get(BillingService);
    const sub = await billing.create(null, w.A.id, { status: 'TRIAL', trialDays: 1 });
    await prisma.subscription.update({ where: { id: sub.id }, data: { trialEndsAt: new Date(Date.now() - 1000) } });
    await billing.runLifecycle();
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } })).status).toBe('PENDING_PAYMENT');
    await api(admin, 'post', `/v1/admin/subscriptions/${sub.id}/status`).send({ status: 'SUSPENDED' }).expect(200);
    expect((await api(admin, 'post', `/v1/admin/subscriptions/${sub.id}/status`).send({ status: 'TRIAL' })).status).toBe(409);
    expect((await prisma.loyaltyCard.findUniqueOrThrow({ where: { id: card.id } })).stampCount).toBe(1);
  });

  it('support : ticket avec pièce jointe vérifiée, réponse admin, isolation entre commerces', async () => {
    const admin = await adminSession();
    const t = await api(w.managerA, 'post', '/v1/pro/support/tickets').send({ subject: 'QR illisible', body: 'Le QR ne passe pas sur Android', priority: 'HIGH', attachments: [{ filename: 'capture.png', data: PNG.toString('base64') }] }).expect(201);
    expect((await api(w.managerA, 'post', '/v1/pro/support/tickets').send({ subject: 'Virus', body: 'fichier exe', attachments: [{ filename: 'x.exe', data: Buffer.from('MZ\x90\x00').toString('base64') }] })).status).toBe(415);
    expect((await api(w.managerB, 'get', `/v1/pro/support/tickets/${t.body.id}`)).status).toBe(404);
    await api(admin, 'post', `/v1/admin/support/tickets/${t.body.id}/messages`).send({ body: 'Nous regardons.', status: 'IN_PROGRESS' }).expect(201);
    const d = await api(w.managerA, 'get', `/v1/pro/support/tickets/${t.body.id}`).expect(200);
    expect(d.body.status).toBe('IN_PROGRESS'); expect(d.body.messages).toHaveLength(2);
    const att = d.body.messages[0].attachments[0];
    expect((await api(w.managerA, 'get', `/v1/support/attachments/${att.id}`)).status).toBe(200);
    expect((await api(w.managerB, 'get', `/v1/support/attachments/${att.id}`)).status).toBe(404);
  });
});

describe('Phase 4 — éditeur de carte et supports', () => {
  let w: World;
  beforeEach(async () => { w = await world(); });

  it('brouillon -> publication visible par le client, sans effet sur les soldes ; seuil verrouillé si actif', async () => {
    const { client, card } = await joinCard('design@c.test', w.A.slug);
    await buy(w.staffA, card.id).expect(200);
    const st = await api(w.managerA, 'get', '/v1/manager/design').expect(200);
    const draft = { ...st.body.defaults, title: 'Carte VIP', stampShape: 'hexagon', stampIcon: 'coffee', colors: { ...st.body.defaults.colors, stampFilled: '#123456' } };
    await api(w.managerA, 'put', '/v1/manager/design/draft').send(draft).expect(200);
    expect((await api(w.managerA, 'post', '/v1/manager/design/publish').send({ threshold: 5 })).body.code).toBe('REGLES_VERROUILLEES');
    await api(w.managerA, 'post', '/v1/manager/design/publish').send({}).expect(200);
    const c = await api(client, 'get', `/v1/me/cards/${card.id}`).expect(200);
    expect(c.body.merchant.design.title).toBe('Carte VIP'); expect(c.body.stampCount).toBe(1);
    const up = await api(w.managerA, 'post', '/v1/manager/assets/STAMP_ICON').set('Content-Type', 'image/png').send(PNG).expect(201);
    expect((await raw().get(up.body.url.replace('/api', ''))).status).toBe(200);
    expect((await api(w.managerA, 'post', '/v1/manager/assets/STAMP_ICON').set('Content-Type', 'image/png').send(Buffer.from('<svg/>'))).status).toBe(415);
  });

  it('supports A4/A5/A6/comptoir/carré/story : SVG avec QR réel et textes échappés', async () => {
    for (const f of ['a4', 'a5', 'a6', 'counter', 'square', 'story']) {
      const r = await api(w.managerA, 'get', `/v1/manager/supports/${f}?title=${encodeURIComponent('<b>X</b>')}`).buffer(true).parse((res, cb) => { let d = ''; res.on('data', (c: Buffer) => (d += c)); res.on('end', () => cb(null, d)); }).expect(200);
      expect(String(r.body)).toContain('data:image/svg+xml;base64,'); expect(String(r.body)).not.toContain('<b>X</b>');
    }
    expect((await api(w.managerA, 'get', '/v1/manager/supports/a3')).status).toBe(400);
  });
});

describe('Phases 5 et 6 — statistiques et marketing', () => {
  let w: World;
  beforeEach(async () => { w = await world(); });

  it('statistiques avancées du commerce, isolées par commerce', async () => {
    const { card } = await joinCard('stat@c.test', w.A.slug);
    for (let i = 0; i < 3; i++) await buy(w.staffA, card.id).expect(200);
    const s = await api(w.managerA, 'get', '/v1/manager/insights/summary').expect(200);
    expect(s.body.stamps).toBe(3); expect(s.body.activeClients).toBe(1); expect(s.body.regularClients).toBe(1); expect(s.body.returnRate).toBe(0); expect(s.body.multiPurchaseRate).toBe(100); // V4 : trois achats le même jour = un seul jour de visite
    expect(s.body.definitions.returnRate).toBeTruthy();
    expect((await api(w.managerB, 'get', '/v1/manager/insights/summary')).body.stamps).toBe(0);
    const ch = await api(w.managerA, 'get', '/v1/manager/insights/charts').expect(200);
    expect(ch.body.weekday.reduce((a: number, x: { n: number }) => a + x.n, 0)).toBe(3);
    expect((await api(w.managerA, 'get', '/v1/manager/insights/staff')).body[0].stamps).toBe(3);
    expect((await api(w.managerA, 'get', '/v1/manager/insights/customers?filter=regular')).body).toHaveLength(1);
    const x = await api(w.managerA, 'get', '/v1/manager/insights/export?dataset=customers&format=xls').expect(200);
    expect(x.headers['content-type']).toContain('ms-excel');
  });

  it('campagne : seuls les clients consentants reçoivent ; désinscription ; plafond hebdomadaire', async () => {
    const yes = await joinCard('yes@c.test', w.A.slug);
    await api(yes.client, 'patch', `/v1/me/cards/${yes.card.id}/consent`).send({ granted: true }).expect(200);
    await joinCard('no@c.test', w.A.slug);
    const aud = await api(w.managerA, 'post', '/v1/manager/campaigns/audience').send({ segment: 'ALL' }).expect(200);
    expect(aud.body).toMatchObject({ recipients: 1, consenting: 1, totalCards: 2 });
    const mk = async (name: string) => (await api(w.managerA, 'post', '/v1/manager/campaigns').send({ name, title: 'Promo', body: 'Café offert', segment: 'ALL', channel: 'EMAIL' }).expect(201)).body.id;
    const c1 = await mk('c1');
    expect((await api(w.managerA, 'post', `/v1/manager/campaigns/${c1}/publish`)).body.sent).toBe(1);
    expect((await api(yes.client, 'get', '/v1/me/inbox')).body.unread).toBe(1);
    expect(mail.lastTo('yes@c.test')!.text).toContain('/desinscription?c=');
    expect(mail.lastTo('no@c.test')?.subject ?? '').not.toContain('Promo');
    await api(w.managerA, 'post', `/v1/manager/campaigns/${await mk('c2')}/publish`).expect(200);
    expect((await api(w.managerA, 'post', `/v1/manager/campaigns/${await mk('c3')}/publish`)).body.sent).toBe(0); // plafond 2/semaine
    const mkt = app.get(MarketingService);
    await raw().post('/v1/public/unsubscribe').send({ c: yes.card.id, t: mkt.unsubscribeToken(yes.card.id) }).expect(200);
    expect((await prisma.loyaltyCard.findUniqueOrThrow({ where: { id: yes.card.id } })).marketingConsent).toBe(false);
    expect((await raw().post('/v1/public/unsubscribe').send({ c: yes.card.id, t: 'x'.repeat(32) })).status).toBe(400);
    expect(await prisma.consentEvent.count({ where: { cardId: yes.card.id } })).toBe(2);
  });

  it('coupon : idempotent, plafond respecté sous concurrence, limite par client', async () => {
    const { card } = await joinCard('coupon@c.test', w.A.slug);
    await api(w.managerA, 'post', '/v1/manager/coupons').send({ code: 'noel-26', name: 'Noël', maxUses: 3 }).expect(201);
    const k = key();
    const a = await api(w.staffA, 'post', '/v1/pro/coupons/redeem', k).send({ code: 'NOEL-26' }).expect(200);
    const b = await api(w.staffA, 'post', '/v1/pro/coupons/redeem', k).send({ code: 'NOEL-26' }).expect(200);
    expect(a.body.usedCount).toBe(1); expect(b.body.replayed).toBe(true);
    const rs = await Promise.all(Array.from({ length: 6 }, () => api(w.staffA, 'post', '/v1/pro/coupons/redeem', key()).send({ code: 'NOEL-26' })));
    expect(rs.filter((r) => r.status === 200)).toHaveLength(2);
    expect((await prisma.coupon.findFirstOrThrow({ where: { code: 'NOEL-26' } })).usedCount).toBe(3);
    expect((await api(w.staffB, 'post', '/v1/pro/coupons/redeem', key()).send({ code: 'NOEL-26' })).status).toBe(404); // autre commerce
    await api(w.managerA, 'post', '/v1/manager/coupons').send({ code: 'UNE-FOIS', name: 'Unique', perCardLimit: 1 }).expect(201);
    await api(w.staffA, 'post', '/v1/pro/coupons/redeem', key()).send({ code: 'UNE-FOIS', cardId: card.id }).expect(200);
    expect((await api(w.staffA, 'post', '/v1/pro/coupons/redeem', key()).send({ code: 'UNE-FOIS', cardId: card.id })).body.code).toBe('COUPON_DEJA_UTILISE');
  });

  it('automatisation « cadeau disponible » : notification de service, une seule fois', async () => {
    // Commerce dedie au seuil 1 (le seuil d'un programme actif est verrouille en base, a juste titre).
    const M = await mkMerchant('shop-one', 'ACTIVE', 1);
    await mkMember(M.id, 'staff-one@t.test', 'STAFF'); await mkMember(M.id, 'manager-one@t.test', 'MANAGER');
    const staff = await login('staff-one@t.test', 'pro'), manager = await login('manager-one@t.test', 'pro');
    const { client, card } = await joinCard('auto@c.test', 'shop-one');
    await buy(staff, card.id).expect(200);
    await api(manager, 'patch', '/v1/manager/automations/REWARD_AVAILABLE').send({ enabled: true }).expect(200);
    const mkt = app.get(MarketingService);
    await mkt.runAutomations(); await mkt.runAutomations();
    const inbox = await api(client, 'get', '/v1/me/inbox').expect(200);
    expect(inbox.body.items.filter((i: { kind: string }) => i.kind === 'SERVICE')).toHaveLength(1);
  });
});

describe('Phase 7 — inscription autonome et données personnelles', () => {
  beforeEach(async () => { await world(); });

  it('inscription d’un commerce : session pro, essai, activation après vérification de l’e-mail', async () => {
    await clearRateState();
    await prisma.plan.create({ data: { code: 'monthly-eu', name: 'Mensuel', interval: 'MONTHLY', currency: 'EUR', priceCents: 2000, trialDays: 3 } });
    const r = await raw().post('/v1/public/signup').send({ account: { firstName: 'Lina', lastName: 'K', email: 'lina@boutique.test', password: TEST_PASSWORD }, merchant: { name: 'Boulangerie Lina', country: 'BE', category: 'boulangerie' }, acceptTerms: true }).expect(201);
    expect(r.body.slug).toBe('boulangerie-lina');
    const c = { cookie: (r.headers['set-cookie'] as unknown as string[])[0].split(';')[0], csrf: r.body.csrfToken, kind: 'PRO' };
    expect((await api(c, 'get', '/v1/manager/subscription')).body.subscription.status).toBe('TRIAL');
    expect((await api(c, 'post', '/v1/manager/onboarding/activate')).body.code).toBe('EMAIL_NON_VERIFIE');
    const token = /token=([\w-]+)/.exec(mail.lastTo('lina@boutique.test')!.text)![1];
    await raw().post('/v1/auth/email/verify').send({ token }).expect(200);
    await api(c, 'post', '/v1/manager/onboarding/activate').expect(200);
    expect((await raw().get('/v1/public/merchants/boulangerie-lina')).body.joinOpen).toBe(true);
    expect((await raw().post('/v1/public/signup').send({ account: { firstName: 'X', lastName: 'Y', email: 'lina@boutique.test', password: TEST_PASSWORD }, merchant: { name: 'Autre', country: 'FR' }, acceptTerms: true })).body.code).toBe('COMPTE_EXISTANT');
  });

  it('export des données et suppression traitée (pseudonymisation, connexion impossible)', async () => {
    const admin = await adminSession();
    const { client } = await joinCard('rgpd@c.test', 'shop-a');
    const ex = await api(client, 'get', '/v1/me/export').expect(200);
    expect(JSON.parse(ex.text).account.email).toBe('rgpd@c.test');
    await api(client, 'post', '/v1/me/data-requests').send({ kind: 'DELETION' }).expect(202);
    const reqs = await api(admin, 'get', '/v1/admin/data-requests').expect(200);
    await api(admin, 'post', `/v1/admin/data-requests/${reqs.body[0].id}/process`).send({ decision: 'DONE' }).expect(200);
    expect(await prisma.user.findUnique({ where: { normalizedEmail: 'rgpd@c.test' } })).toBeNull();
    expect((await raw().post('/v1/auth/login').send({ email: 'rgpd@c.test', password: TEST_PASSWORD })).status).toBe(401);
  });

  it('contact public avec champ anti-robot', async () => {
    await clearRateState();
    await raw().post('/v1/public/contact').send({ name: 'Paul', email: 'p@x.test', topic: 'demo', message: 'Je veux une démonstration.' }).expect(202);
    expect((await raw().post('/v1/public/contact').send({ name: 'Bot', email: 'b@x.test', message: 'spam spam spam', website: 'http://spam' })).status).toBe(400);
  });
});
