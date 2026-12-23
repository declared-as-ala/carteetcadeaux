import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { app, api, clearRateState, joinCard, login, mail, prisma, startApp, stopApp, world, World, TEST_PASSWORD } from './helpers';
import { InactivityService } from '../src/marketing/inactivity.service';
import { TemplatesService } from '../src/marketing/templates.service';
import { netCents } from '../src/billing/billing.service';
import { discountFor } from '../src/billing/promo.service';

beforeAll(startApp);
afterAll(stopApp);
const raw = () => request(app.getHttpServer());
async function admin() { await prisma.user.upsert({ where: { normalizedEmail: 'root@cc.test' }, update: { isPlatformAdmin: true }, create: { email: 'root@cc.test', normalizedEmail: 'root@cc.test', isPlatformAdmin: true, emailVerifiedAt: new Date() } }); return login('root@cc.test', 'admin'); }

/** Insere un achat valide a une date precise (le journal est immuable en UPDATE/DELETE, pas en INSERT). */
async function purchaseAt(w: World, cardId: string, at: Date, seq: number) {
  const before = seq - 1;
  await prisma.$executeRaw`INSERT INTO loyalty_operations (id, merchant_id, card_id, actor_user_id, type, seq, stamps_before, stamps_after, rewards_avail_before, rewards_avail_after, idempotency_key, created_at)
    VALUES (${randomUUID()}::uuid, ${w.A.id}::uuid, ${cardId}::uuid, ${w.staffAUserId}::uuid, 'PURCHASE', ${seq}, ${before}, ${seq}, 0, 0, ${`seed-${randomUUID()}`}, ${at})`;
}
const daysAgo = (n: number) => new Date(Date.now() - n * 86400_000);

describe('V4 lot 1 — état de mise en place (une seule règle serveur)', () => {
  let w: World;
  beforeEach(async () => { w = await world(); });

  it('programme ouvert : jamais de bandeau, même si une étape est restée mémorisée ; consulter une étape ne relance rien', async () => {
    await prisma.merchant.update({ where: { id: w.A.id }, data: { onboardingStep: 'design', signupSource: 'SELF' } });
    const o = (await api(w.managerA, 'get', '/v1/manager/onboarding').expect(200)).body;
    expect(o.setup).toBe('OPEN'); expect(o.step).toBeNull();
    await api(w.managerA, 'post', '/v1/manager/onboarding/step').send({ step: 'qr' }).expect(200);
    expect((await prisma.merchant.findUniqueOrThrow({ where: { id: w.A.id } })).onboardingStep).toBe('design'); // inchangé : aucune réouverture de l'assistant
    expect((await api(w.managerA, 'get', '/v1/manager/onboarding').expect(200)).body.setup).toBe('OPEN');
  });

  it('commerce en préparation : reprise à la bonne étape', async () => {
    await prisma.merchant.update({ where: { id: w.A.id }, data: { status: 'PREPARATION', onboardingStep: 'qr', signupSource: 'SELF' } });
    const o = (await api(w.managerA, 'get', '/v1/manager/onboarding').expect(200)).body;
    expect(o.setup).toBe('PREPARING'); expect(o.resumeStep).toBe('qr');
    await api(w.managerA, 'post', '/v1/manager/onboarding/step').send({ step: 'done' }).expect(200);
    expect((await prisma.merchant.findUniqueOrThrow({ where: { id: w.A.id } })).onboardingStep).toBeNull();
  });
});

describe('V4 lot 3 — statistiques et inactivité', () => {
  let w: World;
  beforeEach(async () => { w = await world(); });

  it('dix achats le même jour = un jour de visite, 0 % de retour ; un achat le lendemain = 100 %', async () => {
    const { card } = await joinCard('un-client@c.test', 'shop-a');
    const day1 = new Date('2026-03-10T12:00:00Z');
    for (let i = 1; i <= 10; i++) await purchaseAt(w, card.id, new Date(day1.getTime() + i * 60_000), i);
    const qs = '?from=2026-03-01&to=2026-03-31';
    const a = (await api(w.managerA, 'get', `/v1/manager/insights/summary${qs}`).expect(200)).body;
    expect(a.purchases).toBe(10); expect(a.stamps).toBe(10); expect(a.visitDays).toBe(1); expect(a.activeClients).toBe(1);
    expect(a.returnRate).toBe(0); expect(a.returnRateBase.returning).toBe(0);
    expect(a.multiPurchaseClients).toBe(1); // l'ancien indicateur est conservé sous un nom honnête
    await purchaseAt(w, card.id, new Date('2026-03-11T12:00:00Z'), 11);
    const b = (await api(w.managerA, 'get', `/v1/manager/insights/summary${qs}`).expect(200)).body;
    expect(b.visitDays).toBe(2); expect(b.returnRate).toBe(100);
    // Période sans client actif : « Aucune donnée » (null), jamais 0 %.
    const c = (await api(w.managerA, 'get', '/v1/manager/insights/summary?from=2025-01-01&to=2025-01-31').expect(200)).body;
    expect(c.returnRate).toBeNull();
  });

  it('inactifs : limites à 29, 30 et 31 jours ; jamais d’achat à part ; un nouvel achat retire le client des inactifs', async () => {
    const ids: Record<string, string> = {};
    for (const n of [29, 30, 31]) { const { card } = await joinCard(`inact-${n}@c.test`, 'shop-a', `J${n}`); ids[`J${n}`] = card.id; await purchaseAt(w, card.id, daysAgo(n), 1); }
    const { card: never } = await joinCard('never@c.test', 'shop-a', 'Never');
    const list = async (f: string) => (await api(w.managerA, 'get', `/v1/manager/insights/customers?filter=${f}`).expect(200)).body as { firstName: string; inactiveDays: number | null; neverPurchased: boolean; lastPurchaseAt: string | null }[];
    const inactive = (await list('inactive')).map((c) => c.firstName).sort();
    expect(inactive).toEqual(['J30', 'J31']);
    expect((await list('never')).map((c) => c.firstName)).toEqual(['Never']);
    const summary = (await api(w.managerA, 'get', '/v1/manager/insights/summary').expect(200)).body;
    expect(summary.inactiveClients).toBe(2); expect(summary.neverPurchased).toBe(1);
    await purchaseAt(w, ids.J31, new Date(), 2);
    expect((await list('inactive')).map((c) => c.firstName)).toEqual(['J30']);
    void never;
  });

  it('audit : les alertes sont résumées en phrase lisible, sans conclure à une fraude', async () => {
    const root = await admin();
    const { card } = await joinCard('vel@c.test', 'shop-a');
    await prisma.auditLog.create({ data: { action: 'alert.card_velocity', merchantId: w.A.id, targetType: 'card', targetId: card.id, metadata: { purchases10min: 4, window: 1 } } });
    const rows = (await api(root, 'get', '/v1/admin/audit?alerts=1').expect(200)).body as { summary: string | null; link: string | null; ref: string | null }[];
    expect(rows[0].summary).toContain('4 achats validés en 10 minutes sur la même carte');
    expect(rows[0].summary).toContain('à vérifier'); expect(rows[0].summary).not.toMatch(/fraude/i);
    expect(rows[0].link).toContain(`/admin/commerces/${w.A.id}`); expect(rows[0].ref).toMatch(/^…[0-9A-F]{4}$/);
  });
});

describe('V4 lot 4 — modèles d’e-mails', () => {
  beforeEach(async () => { await world(); });

  it('variables inconnues, liens et balises refusés ; brouillon → publication → restauration ; envoi de test limité aux boîtes autorisées', async () => {
    const root = await admin();
    const bad = await api(root, 'put', '/v1/admin/email-templates/WELCOME/fr').send({ subject: 'Salut {{secret}}', body: 'Cliquez https://evil.test' }).expect(400);
    expect(bad.body.message).toContain('{{secret}}'); expect(bad.body.message).toContain('liens');
    await api(root, 'put', '/v1/admin/email-templates/WELCOME/fr').send({ subject: 'Hello {{firstName}}', body: 'Bienvenue {{firstName}} chez {{merchantName}}.' }).expect(200);
    const tpl = app.get(TemplatesService);
    expect((await tpl.resolve('WELCOME', 'fr')).source).toBe('default'); // un brouillon n'est jamais utilisé
    await api(root, 'post', '/v1/admin/email-templates/WELCOME/fr/publish').expect(200);
    expect((await tpl.content('WELCOME', 'fr', { firstName: 'Nora', merchantName: 'Café' })).subject).toBe('Hello Nora');
    expect((await tpl.content('WELCOME', 'en', { firstName: 'Nora', merchantName: 'Café', trialDays: 3 })).subject).toBe('Welcome to Carte & Cadeaux'); // autre langue : défaut
    const pv = (await api(root, 'post', '/v1/admin/email-templates/WELCOME/ar/preview').send({}).expect(200)).body;
    expect(pv.dir).toBe('rtl'); expect(pv.html).toContain('dir="rtl"');
    await api(root, 'post', '/v1/admin/email-templates/WELCOME/fr/test').send({ to: 'inconnu@ailleurs.test' }).expect(403);
    mail.captured.length = 0;
    await api(root, 'post', '/v1/admin/email-templates/WELCOME/fr/test').send({ to: 'root@cc.test' }).expect(200);
    expect(mail.lastTo('root@cc.test')!.subject).toContain('[TEST]');
    await api(root, 'post', '/v1/admin/email-templates/WELCOME/fr/restore').expect(200);
    expect((await tpl.resolve('WELCOME', 'fr')).source).toBe('default');
  });

  it('un commerce ne modifie que sa propre relance ; les modèles de la plateforme lui restent fermés', async () => {
    const w = await world();
    await api(w.managerA, 'put', '/v1/manager/inactivity/template/fr').send({ subject: 'On vous attend chez {{merchantName}}', body: 'Bonjour {{firstName}}, cela fait {{daysInactive}} jours.' }).expect(200);
    await api(w.managerA, 'post', '/v1/manager/inactivity/template/fr/publish').expect(200);
    const tpl = app.get(TemplatesService);
    expect((await tpl.resolve('INACTIVITY', 'fr', w.A.id)).source).toBe('merchant');
    expect((await tpl.resolve('INACTIVITY', 'fr', w.B.id)).source).toBe('default'); // l'autre commerce n'est pas touché
    await api(w.managerA, 'get', '/v1/admin/email-templates').expect(403);
  });
});

describe('V4 lot 4 — relance automatique des clients inactifs', () => {
  let w: World;
  beforeEach(async () => { w = await world(); mail.captured.length = 0; });
  const svc = () => app.get(InactivityService);
  async function inactiveCustomer(email: string, days = 40, opts: { consent?: boolean; verified?: boolean } = {}) {
    const { card } = await joinCard(email, 'shop-a', email.split('@')[0]);
    await prisma.loyaltyCard.update({ where: { id: card.id }, data: { marketingConsent: opts.consent ?? true } });
    if (opts.verified === false) await prisma.user.update({ where: { id: card.userId }, data: { emailVerifiedAt: null } });
    await purchaseAt(w, card.id, daysAgo(days), 1);
    return card;
  }
  const enable = (extra: Record<string, unknown> = {}) => prisma.inactivityReminder.upsert({ where: { merchantId: w.A.id }, create: { merchantId: w.A.id, enabled: true, includeExisting: true, enabledAt: daysAgo(60), ...extra }, update: { enabled: true, includeExisting: true, enabledAt: daysAgo(60), ...extra } });

  it('désactivée par défaut : aucun envoi, aucun historique', async () => {
    await inactiveCustomer('a@c.test');
    expect(await svc().run()).toEqual({ sent: 0, skipped: 0, failed: 0 });
    expect(await prisma.inactivityDelivery.count()).toBe(0); expect(mail.captured.length).toBe(0);
  });

  it('une seule relance par période, avec lien de désinscription ; exclus : sans accord, e-mail non vérifié ; pause respectée', async () => {
    await inactiveCustomer('ok@c.test'); await inactiveCustomer('noconsent@c.test', 40, { consent: false }); await inactiveCustomer('unverified@c.test', 40, { verified: false }); await inactiveCustomer('recent@c.test', 10);
    await enable();
    const aud = (await api(w.managerA, 'get', '/v1/manager/inactivity').expect(200)).body.audience;
    expect(aud.eligible).toBe(1); expect(aud.excluded.noConsent).toBe(1); expect(aud.excluded.emailNotVerified).toBe(1);
    await prisma.inactivityReminder.update({ where: { merchantId: w.A.id }, data: { paused: true } });
    expect((await svc().run()).sent).toBe(0); // en pause
    await prisma.inactivityReminder.update({ where: { merchantId: w.A.id }, data: { paused: false } });
    const r1 = await svc().run(); expect(r1.sent).toBe(1);
    const r2 = await svc().run(); expect(r2.sent).toBe(0); // pas de doublon sur le second passage
    expect(mail.captured.length).toBe(1);
    expect(mail.captured[0].to).toBe('ok@c.test'); expect(mail.captured[0].text).toContain('/desinscription?c=');
    const d = await prisma.inactivityDelivery.findMany(); expect(d.length).toBe(1); expect(d[0].status).toBe('SIMULATED');
  });

  it('deux exécutions simultanées : un seul message', async () => {
    await inactiveCustomer('conc@c.test'); await enable();
    await Promise.all([svc().run(), svc().run(), svc().run()]);
    expect(mail.captured.length).toBe(1); expect(await prisma.inactivityDelivery.count()).toBe(1);
  });

  it('achat ou retrait du consentement APRÈS la réservation : l’envoi est annulé à la reverification', async () => {
    const c1 = await inactiveCustomer('buy@c.test'); const c2 = await inactiveCustomer('opt@c.test'); await enable();
    const cycle = async (id: string) => (await prisma.$queryRaw<{ k: string }[]>`SELECT to_char(max(created_at) AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISSMS') AS k FROM loyalty_operations WHERE card_id = ${id}::uuid`)[0].k;
    const k1 = await cycle(c1.id), k2 = await cycle(c2.id);
    await prisma.inactivityDelivery.createMany({ data: [{ merchantId: w.A.id, cardId: c1.id, cycleKey: k1 }, { merchantId: w.A.id, cardId: c2.id, cycleKey: k2 }] });
    await purchaseAt(w, c1.id, new Date(), 2); // nouvel achat avant l'envoi
    await prisma.loyaltyCard.update({ where: { id: c2.id }, data: { marketingConsent: false } }); // consentement retiré
    expect(await svc().sendOne(w.A.id, c1.id, k1)).toBe('SKIPPED');
    expect(await svc().sendOne(w.A.id, c2.id, k2)).toBe('SKIPPED');
    expect(mail.captured.length).toBe(0);
  });

  it('sans « inclure les déjà inactifs » : aucun envoi rétroactif ; un nouvel achat ouvre un futur cycle', async () => {
    const c = await inactiveCustomer('old@c.test', 45);
    await enable({ includeExisting: false, enabledAt: new Date() }); // activée aujourd'hui : le client était déjà inactif
    expect((await svc().run()).sent).toBe(0);
    await enable({ includeExisting: true });
    expect((await svc().run()).sent).toBe(1);
    await purchaseAt(w, c.id, daysAgo(35), 2); // nouvelle période d'inactivité (autre dernier achat)
    expect((await svc().run()).sent).toBe(1);
    expect(await prisma.inactivityDelivery.count()).toBe(2);
  });
});

describe('V4 lot 5 — codes promotionnels', () => {
  beforeEach(async () => { await world(); await clearRateState(); });
  const signupBody = (email: string, planId: string, extra: Record<string, unknown> = {}) => ({ planId, account: { firstName: 'Lina', lastName: 'K', email, password: TEST_PASSWORD }, merchant: { name: `Commerce ${email}`, country: 'FR' }, acceptTerms: true, ...extra });

  it('arrondis TND et EUR, jamais négatif ni supérieur au prix ; netCents après la fin de la remise', () => {
    expect(discountFor({ percentOff: 15, amountOffCents: null }, 20000)).toBe(3000);
    expect(discountFor({ percentOff: 33, amountOffCents: null }, 2000)).toBe(660);
    expect(discountFor({ percentOff: 33, amountOffCents: null }, 1999)).toBe(660); // arrondi au plus proche
    expect(discountFor({ percentOff: null, amountOffCents: 99999 }, 2000)).toBe(2000);
    const sub = { priceCents: 2000, discountCents: 500, discountEndsAt: new Date('2026-06-01T00:00:00Z') };
    expect(netCents(sub, new Date('2026-05-31T23:00:00Z'))).toBe(1500);
    expect(netCents(sub, new Date('2026-06-01T00:00:00Z'))).toBe(2000); // fin de la remise : tarif normal
  });

  it('création inactive ; codes inconnu, inactif, expiré, épuisé, incompatible ; l’aperçu ne consomme rien', async () => {
    const root = await admin();
    const eu = await prisma.plan.create({ data: { code: 'm-eu', name: 'Mensuel', interval: 'MONTHLY', currency: 'EUR', priceCents: 2000, trialDays: 3 } });
    const tn = await prisma.plan.create({ data: { code: 'm-tn', name: 'Mensuel TN', interval: 'MONTHLY', currency: 'TND', priceCents: 20000, trialDays: 3 } });
    const mk = (b: Record<string, unknown>) => api(root, 'post', '/v1/admin/promo-codes').send({ name: 'Test', months: 3, ...b });
    const c = await mk({ code: 'bienvenue10', percentOff: 10 }).expect(201);
    expect(c.body.active).toBe(false); expect(c.body.code).toBe('BIENVENUE10');
    await mk({ code: 'bienvenue10', percentOff: 10 }).expect(409);
    await mk({ code: 'NEGATIF', amountOffCents: -5, currency: 'EUR' }).expect(400);
    await mk({ code: 'DEUX', percentOff: 10, amountOffCents: 100, currency: 'EUR' }).expect(400);
    const preview = (code: string, planId: string) => raw().post('/v1/public/promo/preview').send({ code, planId });
    expect((await preview('INCONNU', eu.id)).body.code).toBe('CODE_INCONNU');
    expect((await preview('BIENVENUE10', eu.id)).body.code).toBe('CODE_INACTIF');
    await api(root, 'patch', `/v1/admin/promo-codes/${c.body.id}`).send({ active: true }).expect(200);
    const ok = (await preview('bienvenue10', eu.id).expect(200)).body;
    expect(ok.discountCents).toBe(200); expect(ok.discountedPriceCents).toBe(1800); expect(ok.resumePriceCents).toBe(2000); expect(ok.dueDuringTrialCents).toBe(0); expect(ok.months).toBe(3);
    expect((await prisma.promoCode.findUniqueOrThrow({ where: { id: c.body.id } })).usedCount).toBe(0); // un aperçu ne consomme rien
    const eur = await mk({ code: 'CINQEUROS', amountOffCents: 500, currency: 'EUR' }).expect(201);
    await api(root, 'patch', `/v1/admin/promo-codes/${eur.body.id}`).send({ active: true }).expect(200);
    expect((await preview('CINQEUROS', tn.id)).body.code).toBe('CODE_INCOMPATIBLE'); // devise incompatible
    const old = await mk({ code: 'EXPIRE', percentOff: 20, validTo: new Date(Date.now() - 86400_000).toISOString() }).expect(201);
    await api(root, 'patch', `/v1/admin/promo-codes/${old.body.id}`).send({ active: true }).expect(200);
    expect((await preview('EXPIRE', eu.id)).body.code).toBe('CODE_EXPIRE');
    const one = await mk({ code: 'UNSEUL', percentOff: 50, maxUses: 1 }).expect(201);
    await api(root, 'patch', `/v1/admin/promo-codes/${one.body.id}`).send({ active: true }).expect(200);
    await prisma.promoCode.update({ where: { id: one.body.id }, data: { usedCount: 1 } });
    expect((await preview('UNSEUL', eu.id)).body.code).toBe('CODE_EPUISE');
  });

  it('dernière utilisation simultanée : une seule inscription obtient la remise ; le quota n’est jamais dépassé ; la remise suit l’abonnement', async () => {
    const root = await admin();
    const eu = await prisma.plan.create({ data: { code: 'm-eu2', name: 'Mensuel', interval: 'MONTHLY', currency: 'EUR', priceCents: 2000, trialDays: 3 } });
    const p = await api(root, 'post', '/v1/admin/promo-codes').send({ code: 'DERNIER', name: 'Dernier', percentOff: 25, months: 2, maxUses: 1 }).expect(201);
    await api(root, 'patch', `/v1/admin/promo-codes/${p.body.id}`).send({ active: true }).expect(200);
    const [a, b] = await Promise.all([
      raw().post('/v1/public/signup').send(signupBody('p1@c.test', eu.id, { promoCode: 'DERNIER', expectedDiscountCents: 500 })),
      raw().post('/v1/public/signup').send(signupBody('p2@c.test', eu.id, { promoCode: 'DERNIER', expectedDiscountCents: 500 })),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    expect((await prisma.promoCode.findUniqueOrThrow({ where: { id: p.body.id } })).usedCount).toBe(1);
    const sub = await prisma.subscription.findFirstOrThrow({ where: { promoCodeId: p.body.id } });
    expect(sub.discountCents).toBe(500); expect(sub.trialDays).toBe(3); expect(sub.discountEndsAt).toBeNull(); // la durée court à partir de l'ouverture du programme
    expect(await prisma.promoRedemption.count()).toBe(1);
    // Un échec d'inscription ne consomme rien : le perdant de la course n'a ni commerce ni compte.
    expect(await prisma.merchant.count({ where: { signupSource: 'SELF' } })).toBe(1);
  });

  it('remise annoncée différente de celle du serveur : refus avec demande de confirmation (OFFRE_MODIFIEE)', async () => {
    const root = await admin();
    const eu = await prisma.plan.create({ data: { code: 'm-eu3', name: 'Mensuel', interval: 'MONTHLY', currency: 'EUR', priceCents: 2000, trialDays: 3 } });
    const p = await api(root, 'post', '/v1/admin/promo-codes').send({ code: 'CHANGE', name: 'Changement', percentOff: 10, months: 1 }).expect(201);
    await api(root, 'patch', `/v1/admin/promo-codes/${p.body.id}`).send({ active: true }).expect(200);
    const r = await raw().post('/v1/public/signup').send(signupBody('chg@c.test', eu.id, { promoCode: 'CHANGE', expectedDiscountCents: 999 }));
    expect(r.status).toBe(409); expect(r.body.code).toBe('OFFRE_MODIFIEE');
    expect(await prisma.promoRedemption.count()).toBe(0);
  });
});

describe('V4 lot 1 — offre choisie et facturation côté serveur', () => {
  beforeEach(async () => { await world(); await clearRateState(); });
  it('Tunisie → offre en dinars ; offre européenne refusée pour la Tunisie ; tarif changé → confirmation requise', async () => {
    const eu = await prisma.plan.create({ data: { code: 'e1', name: 'Mensuel', interval: 'MONTHLY', currency: 'EUR', priceCents: 2000, trialDays: 3 } });
    const tn = await prisma.plan.create({ data: { code: 't1', name: 'Mensuel TN', interval: 'MONTHLY', currency: 'TND', priceCents: 20000, trialDays: 3 } });
    const body = (email: string, planId: string, country: string, price?: number) => ({ planId, expectedPriceCents: price, account: { firstName: 'N', lastName: 'K', email, password: TEST_PASSWORD }, merchant: { name: `Shop ${email}`, country }, acceptTerms: true });
    expect((await raw().post('/v1/public/signup').send(body('a1@c.test', eu.id, 'TN', 2000))).body.code).toBe('OFFRE_DEVISE');
    expect((await raw().post('/v1/public/signup').send(body('a2@c.test', tn.id, 'FR', 20000))).body.code).toBe('OFFRE_DEVISE');
    expect((await raw().post('/v1/public/signup').send(body('a3@c.test', tn.id, 'TN', 25000))).body.code).toBe('OFFRE_MODIFIEE');
    expect(await prisma.merchant.count({ where: { signupSource: 'SELF' } })).toBe(0); // aucun contrat créé par erreur
    const ok = await raw().post('/v1/public/signup').send({ ...body('a4@c.test', tn.id, 'TN', 20000), lang: 'ar' }).expect(201);
    expect(ok.body.trialDays).toBe(3);
    const sub = await prisma.subscription.findFirstOrThrow({ where: { planId: tn.id } });
    expect(sub.currency).toBe('TND'); expect(sub.priceCents).toBe(20000); expect(sub.status).toBe('TRIAL'); expect(sub.trialEndsAt).toBeNull();
    expect((await prisma.user.findUniqueOrThrow({ where: { normalizedEmail: 'a4@c.test' } })).locale).toBe('ar');
    expect(mail.lastTo('a4@c.test')!.subject).toBe('مرحبًا بك في Carte & Cadeaux'); // e-mail de bienvenue dans la langue choisie
  });
});

describe('V4 lot 5 — impression sur mesure et notification', () => {
  let w: World;
  beforeEach(async () => { w = await world(); await clearRateState(); });
  const order = (extra: Record<string, unknown>, k = `k-${Math.random().toString(36).slice(2, 10)}-abcd`) => api(w.managerA, 'post', '/v1/manager/print/orders', k).send({
    product: 'sticker', quantity: 20, options: [], shippingCountry: 'FR', contact: { name: 'Nora', phone: '0600000000', email: 'nora@c.test', address: '1 rue X', city: 'Paris' }, ...extra });

  it('15 cm = 150 mm ; unité conservée ; valeurs positives ; produit sans sur-mesure refusé ; ordre inchangé après changement de format', async () => {
    const r = await order({ dimensions: { shape: 'rect', width: 15, height: 10, unit: 'cm' } }).expect(201);
    expect(r.body.format).toBe('Sur mesure · 15 × 10 cm');
    expect(r.body.dimensions).toMatchObject({ unit: 'cm', width: 15, height: 10, widthMm: 150, heightMm: 100 });
    const round = await order({ dimensions: { shape: 'round', diameter: 150, unit: 'mm' } }).expect(201);
    expect(round.body.dimensions).toMatchObject({ widthMm: 150, heightMm: 150, unit: 'mm' });
    await order({ dimensions: { shape: 'rect', width: 0, height: 10, unit: 'cm' } }).expect(400);
    await order({ dimensions: { shape: 'rect', width: -3, height: 10, unit: 'cm' } }).expect(400);
    await order({ dimensions: { shape: 'round', unit: 'cm' } }).expect(400); // diamètre manquant
    await order({ product: 'poster', dimensions: { shape: 'rect', width: 10, height: 10, unit: 'cm' } }).expect(400);
    const svg = await api(w.managerA, 'get', '/v1/manager/print/preview?product=sticker&shape=rect&w=30&h=10&unit=cm').expect(200);
    const svgText = svg.text ?? Buffer.from(svg.body).toString('utf8');
    expect(svgText).toContain('width="300mm"'); expect(svgText).toContain('height="100mm"');
  });

  it('sans destinataire : demande enregistrée une fois, notification en attente ; renvoi explicite après configuration, sans doublon', async () => {
    const root = await admin();
    mail.captured.length = 0;
    const r = await order({ format: 'Carré 20 cm' }, 'idem-key-12345').expect(201);
    expect(r.body.notificationPending).toBe(true);
    const again = await order({ format: 'Carré 20 cm' }, 'idem-key-12345').expect(201);
    expect(again.body.id).toBe(r.body.id); expect(await prisma.printOrder.count()).toBe(1); // double clic : une seule demande
    expect(mail.captured.length).toBe(0);
    expect((await api(root, 'post', `/v1/admin/print/orders/${r.body.id}/resend-notification`).expect(409)).body.code).toBe('DESTINATAIRE_MANQUANT');
    const st = await api(root, 'put', '/v1/admin/settings').send({ 'print.notifyEmail': 'devis@artvision.test' });
    expect(st.status, JSON.stringify(st.body)).toBe(200);
    await api(root, 'post', `/v1/admin/print/orders/${r.body.id}/resend-notification`).expect(200);
    expect(mail.captured.filter((m) => m.to === 'devis@artvision.test').length).toBe(1);
    expect(await prisma.printOrder.count()).toBe(1);
  });
});

describe('V4 lot 6 — textes juridiques', () => {
  beforeEach(async () => { await world(); });
  it('brouillon sans invention, publication bloquée tant qu’il reste des passages à compléter, version publiée conservée', async () => {
    const root = await admin();
    const ov = (await api(root, 'get', '/v1/admin/legal').expect(200)).body;
    expect(ov.missing.map((m: { key: string }) => m.key)).toContain('legal.controller');
    expect(ov.missing[0].href).toContain('/admin/parametres#');
    expect((await raw().get('/v1/public/legal/cgu?lang=fr').expect(200)).body.published).toBe(false);
    const g = (await api(root, 'post', '/v1/admin/legal/mentions/fr/generate').expect(200)).body;
    expect(g.placeholders).toBeGreaterThan(0);
    const d = (await api(root, 'get', '/v1/admin/legal/mentions/fr').expect(200)).body;
    expect(d.draft.content).toContain('[À COMPLÉTER');
    expect((await api(root, 'post', '/v1/admin/legal/mentions/fr/publish').expect(409)).body.code).toBe('BROUILLON_INCOMPLET');
    expect((await raw().get('/v1/public/legal/mentions').expect(200)).body.published).toBe(false); // le brouillon n'est jamais public
    await api(root, 'put', '/v1/admin/legal/mentions/fr').send({ content: 'Éditeur : Société Test SARL, 1 rue Exemple.' }).expect(200);
    await api(root, 'post', '/v1/admin/legal/mentions/fr/publish').expect(200);
    const pub = (await raw().get('/v1/public/legal/mentions?lang=fr').expect(200)).body;
    expect(pub.published).toBe(true); expect(pub.version).toBe(1);
    // Une nouvelle version en brouillon ne remplace pas la version publiée avant sa propre publication.
    await api(root, 'put', '/v1/admin/legal/mentions/fr').send({ content: 'Version 2 en cours [À COMPLÉTER : adresse]' }).expect(200);
    expect((await raw().get('/v1/public/legal/mentions?lang=fr').expect(200)).body.content).toContain('Société Test SARL');
    await api(root, 'post', '/v1/admin/legal/privacy/en/generate').expect(400); // brouillon automatique uniquement en français
    await api(null, 'get', '/v1/admin/legal').expect(401);
  });
});
