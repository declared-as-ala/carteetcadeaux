import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { app, api, buy, clearRateState, joinCard, key, login, prisma, startApp, stopApp, world, World, TEST_PASSWORD } from './helpers';
import { BillingService } from '../src/billing/billing.service';

beforeAll(startApp);
afterAll(stopApp);
const raw = () => request(app.getHttpServer());
const cookieOf = (r: request.Response) => (r.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]);

describe('Lot 2 — sessions par espace (cause du rejet CSRF)', () => {
  let w: World;
  beforeEach(async () => { w = await world(); });

  it('client et gérant dans le même navigateur : la connexion client ne remplace plus la session pro', async () => {
    const { card } = await joinCard('cli-same@c.test', w.A.slug);
    await buy(w.staffA, card.id).expect(200);
    // Meme « navigateur » : jarre de cookies commune. Connexion pro puis connexion client.
    await clearRateState();
    const pro = await raw().post('/v1/auth/login').send({ email: 'staff-a@t.test', password: TEST_PASSWORD, space: 'pro' }).expect(200);
    const cli = await raw().post('/v1/auth/login').send({ email: 'cli-same@c.test', password: TEST_PASSWORD, space: 'client' }).expect(200);
    const jar = [...cookieOf(pro), ...cookieOf(cli)];
    expect(jar.some((c) => c.startsWith('av_session_pro='))).toBe(true);
    expect(jar.some((c) => c.startsWith('av_session_client='))).toBe(true);
    // L'onglet pro garde SON jeton CSRF : la recherche par code de secours fonctionne toujours.
    const r = await raw().post('/v1/pro/cards/resolve').set('Cookie', jar.join('; ')).set('X-CSRF-Token', pro.body.csrfToken).set('X-Space', 'pro').send({ code: card.backupCode }).expect(200);
    expect(r.body.stampCount).toBe(1);
    // Et l'onglet client garde la sienne.
    await raw().get('/v1/me/cards').set('Cookie', jar.join('; ')).set('X-Space', 'client').expect(200);
    // Deconnexion d'un seul espace.
    await raw().post('/v1/auth/logout').set('Cookie', jar.join('; ')).set('X-CSRF-Token', cli.body.csrfToken).set('X-Space', 'client').expect(204);
    expect((await raw().post('/v1/pro/cards/resolve').set('Cookie', jar.filter((c) => !c.startsWith('av_session_client')).join('; ')).set('X-CSRF-Token', pro.body.csrfToken).set('X-Space', 'pro').send({ code: card.backupCode })).status).toBe(200);
  });

  it('session absente → 401 « Votre session a expiré » (et non un rejet CSRF trompeur)', async () => {
    const r = await raw().post('/v1/pro/cards/resolve').set('X-CSRF-Token', 'x').set('X-Space', 'pro').send({ code: 'ABCDEFGHJK' });
    expect(r.status).toBe(401);
    expect(r.body.message).toBe('Votre session a expiré. Reconnectez-vous pour continuer.');
  });
});

describe('Lot 2 — offres et essai de 3 jours', () => {
  beforeEach(async () => { await world(); });

  it('devise selon le pays ; essai non consommé en préparation, démarré une seule fois à l’activation', async () => {
    const tn = await prisma.merchant.create({ data: { slug: 'tn-shop', name: 'TN', country: 'TN', offerText: 'x', termsText: 'y', program: { create: { threshold: 10, rewardLabel: 'r', eligibilityText: 'e' } } } });
    const plan = await prisma.plan.create({ data: { code: 'mensuel-tn', name: 'Mensuel', interval: 'MONTHLY', priceCents: 20000, currency: 'TND', trialDays: 3 } });
    const billing = app.get(BillingService);
    const sub = await billing.create(null, tn.id, { planId: plan.id, status: 'TRIAL' });
    expect(sub.currency).toBe('TND'); expect(sub.trialEndsAt).toBeNull(); expect(sub.trialDays).toBe(3);
    const eu = await prisma.plan.create({ data: { code: 'mensuel-eu', name: 'Mensuel', interval: 'MONTHLY', priceCents: 2000, currency: 'EUR', trialDays: 3 } });
    await expect(billing.create(null, tn.id, { planId: eu.id, status: 'TRIAL' })).rejects.toMatchObject({ response: { code: 'OFFRE_DEVISE' } });
    const end = await prisma.$transaction((tx) => billing.startTrialIfPending(null, tn.id, tx));
    expect(Math.round((+end! - Date.now()) / 3600_000)).toBe(72);
    expect(await prisma.$transaction((tx) => billing.startTrialIfPending(null, tn.id, tx))).toBeNull(); // jamais relancé
  });

  it('publie les offres actives et refuse un tarif non valide avant inscription', async () => {
    const eu = await prisma.plan.create({ data: { code: 'mensuel-eu', name: 'Mensuel', interval: 'MONTHLY', currency: 'EUR', priceCents: 2000, trialDays: 3 } });
    const hidden = await prisma.plan.create({ data: { code: 'disabled', name: 'Archive', interval: 'MONTHLY', currency: 'EUR', priceCents: 2000, active: false } });
    const catalog = await raw().get('/v1/public/plans').expect(200);
    expect(catalog.body.map((p: { id: string }) => p.id)).toContain(eu.id);
    expect(catalog.body.map((p: { id: string }) => p.id)).not.toContain(hidden.id);
    const signup = (country: 'FR' | 'BE' | 'TN', planId: string, expectedPriceCents: number) =>
      raw().post('/v1/public/signup').send({
        account: { firstName: 'A', lastName: 'B', email: `v3-${country}@x.test`, password: TEST_PASSWORD },
        merchant: { name: `V3 Commerce ${country}`, country }, planId, expectedPriceCents, acceptTerms: true,
      });
    await clearRateState();
    expect((await signup('TN', eu.id, 2000).expect(409)).body.code).toBe('OFFRE_DEVISE');
    expect((await signup('FR', eu.id, 1999).expect(409)).body.code).toBe('OFFRE_MODIFIEE');
    await signup('FR', hidden.id, 2000).expect(404);
    await signup('FR', eu.id, 2000).expect(201);
    await signup('BE', eu.id, 2000).expect(201);
  });

  it('inscription autonome TN : offre TND rattachée, essai en attente jusqu’à l’activation', async () => {
    await prisma.plan.create({ data: { code: 'mensuel-tn', name: 'Mensuel', interval: 'MONTHLY', priceCents: 20000, currency: 'TND', trialDays: 3 } });
    await clearRateState();
    const r = await raw().post('/v1/public/signup').send({ account: { firstName: 'S', lastName: 'B', email: 'tn@x.test', password: TEST_PASSWORD }, merchant: { name: 'Café Tunis', country: 'TN' }, acceptTerms: true }).expect(201);
    const c = { cookie: cookieOf(r).find((x) => x.startsWith('av_session_pro'))!, csrf: r.body.csrfToken, kind: 'PRO' };
    const s = await api(c, 'get', '/v1/manager/subscription').expect(200);
    expect(s.body.subscription).toMatchObject({ status: 'TRIAL', currency: 'TND', priceCents: 20000, trialPending: true, dueTodayCents: 0, trialDays: 3 });
  });
});

describe('Lot 2 — commandes d’impression Art Vision', () => {
  let w: World;
  beforeEach(async () => { w = await world(); });

  it('devis idempotent → acceptation → BAT v1 corrigé → BAT v2 validé → production ; isolation entre commerces', async () => {
    const admin = await (async () => { await prisma.user.upsert({ where: { normalizedEmail: 'root@cc.test' }, update: { isPlatformAdmin: true }, create: { email: 'root@cc.test', normalizedEmail: 'root@cc.test', isPlatformAdmin: true, emailVerifiedAt: new Date() } }); return login('root@cc.test', 'admin'); })();
    const body = { product: 'poster', format: 'A5', quantity: 50, options: ['Papier mat'], shippingCountry: 'FR', contact: { name: 'Gérant', phone: '+33600000000', email: 'g@x.test', address: '1 rue X', city: 'Paris' } };
    const k = key();
    await api(w.managerA, 'post', '/v1/manager/print/orders', k).send({ ...body, options: ['Papier mat', 'Papier brillant'] }).expect(400).expect(({ body }) => { expect(body.code).toBe('OPTIONS_INCOMPATIBLES'); });
    const a = await api(w.managerA, 'post', '/v1/manager/print/orders', k).send(body).expect(201);
    const b = await api(w.managerA, 'post', '/v1/manager/print/orders', k).send(body).expect(201);
    expect(b.body.id).toBe(a.body.id); expect(b.body.replayed).toBe(true);
    expect(a.body.notificationPending).toBe(true); // aucun destinataire configuré
    const id = a.body.id;
    expect((await api(w.managerB, 'get', `/v1/manager/print/orders/${id}`)).status).toBe(404);
    expect((await api(w.managerA, 'post', `/v1/manager/print/orders/${id}/quote`).send({ decision: 'ACCEPT' })).status).toBe(409); // pas encore de devis
    await api(admin, 'post', `/v1/admin/print/orders/${id}/quote`).send({ amountCents: 4500, shippingCents: 900 }).expect(200);
    await api(w.managerA, 'post', `/v1/manager/print/orders/${id}/quote`).send({ decision: 'ACCEPT' }).expect(200);
    const pdf = Buffer.from('%PDF-1.4\n%test').toString('base64');
    await api(admin, 'post', `/v1/admin/print/orders/${id}/proofs`).send({ filename: 'bat.pdf', data: pdf }).expect(201);
    expect((await api(admin, 'post', `/v1/admin/print/orders/${id}/status`).send({ status: 'IN_PRODUCTION' })).status).toBe(409); // BAT non validé
    await api(w.managerA, 'post', `/v1/manager/print/orders/${id}/proof`).send({ version: 1, decision: 'CHANGES', comment: 'Logo plus grand' }).expect(200);
    await api(admin, 'post', `/v1/admin/print/orders/${id}/proofs`).send({ filename: 'bat2.pdf', data: pdf }).expect(201);
    expect((await api(w.managerA, 'post', `/v1/manager/print/orders/${id}/proof`).send({ version: 1, decision: 'APPROVED' })).status).toBe(409); // version périmée
    await api(w.managerA, 'post', `/v1/manager/print/orders/${id}/proof`).send({ version: 2, decision: 'APPROVED' }).expect(200);
    await api(admin, 'post', `/v1/admin/print/orders/${id}/status`).send({ status: 'IN_PRODUCTION' }).expect(200);
    const d = await api(w.managerA, 'get', `/v1/manager/print/orders/${id}`).expect(200);
    expect(d.body).toMatchObject({ status: 'IN_PRODUCTION', quote: { currency: 'EUR', amountCents: 4500, shippingCents: 900 } });
    expect(d.body.visualSvg).toContain('data:image/svg+xml;base64,'); // QR d'inscription du commerce (URL stable), jamais un QR client
    expect((await api(w.staffA, 'get', '/v1/manager/print/orders')).status).toBe(403);
  });
});
