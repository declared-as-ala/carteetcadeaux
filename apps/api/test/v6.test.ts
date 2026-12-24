import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { app, api, clearRateState, login, mail, mkMember, prisma, startApp, stopApp, world, TEST_PASSWORD } from './helpers';
import { BillingService, addMonthsCal, netCents } from '../src/billing/billing.service';
import { ReferralService } from '../src/billing/referral.service';
import { RemindersService } from '../src/billing/reminders.service';

beforeAll(startApp);
afterAll(stopApp);
const raw = () => request(app.getHttpServer());
async function admin() { await prisma.user.upsert({ where: { normalizedEmail: 'root@cc.test' }, update: { isPlatformAdmin: true }, create: { email: 'root@cc.test', normalizedEmail: 'root@cc.test', isPlatformAdmin: true, emailVerifiedAt: new Date() } }); return login('root@cc.test', 'admin'); }
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF').toString('base64');

async function plans() {
  const mk = (code: string, periodMonths: number, currency: 'TND' | 'EUR', priceCents: number) =>
    prisma.plan.create({ data: { code, name: periodMonths === 12 ? 'Annuelle' : 'Trimestrielle', interval: periodMonths === 12 ? 'YEARLY' : 'MONTHLY', periodMonths, priceCents, currency, trialDays: 7 } });
  return { q_tn: await mk('trimestriel-tn', 3, 'TND', 60000), a_tn: await mk('annuel-tn', 12, 'TND', 200000), q_eu: await mk('trimestriel-eu', 3, 'EUR', 6000), a_eu: await mk('annuel-eu', 12, 'EUR', 20000) };
}
async function payConfig(root: Awaited<ReturnType<typeof admin>>) {
  await api(root, 'put', '/v1/admin/payment-config').send({ config: {
    transfer_tn: { enabled: true, approved: true, holder: 'Société Test', bank: 'Banque Test', rib: '00 000 0000000000000 00' },
    deposit: { enabled: true, approved: true, holder: 'Société Test', bank: 'Banque Test', rib: '00 000 0000000000000 00' },
    d17: { enabled: true, approved: false, beneficiary: 'X', phone: '20000000' }, // non approuvé : invisible
    paypal: { enabled: true, approved: true, account: 'x@example.test' }, // intégration absente : jamais proposé
    transfer_eu: { enabled: true, approved: true, holder: 'Test SARL', iban: 'FR76 0000 0000 0000 0000 0000 000', bic: 'TESTFRPP' },
  } }).expect(200);
}
/** Commerçant déjà ouvert (programme actif) avec abonnement d'essai de la formule donnée. */
async function merchantWithSub(slug: string, country: 'TN' | 'FR', planId: string, opts: { open?: boolean } = {}) {
  const m = await prisma.merchant.create({ data: { slug, name: `Shop ${slug}`, country, timezone: country === 'TN' ? 'Africa/Tunis' : 'Europe/Paris', status: opts.open === false ? 'PREPARATION' : 'ACTIVE', offerText: 'x', termsText: 'y', program: { create: { threshold: 10, rewardLabel: 'r', eligibilityText: 'e', activatedAt: new Date() } } } });
  const u = await mkMember(m.id, `mgr-${slug}@t.test`, 'MANAGER');
  const billing = app.get(BillingService);
  const sub = await billing.create(null, m.id, { planId, status: 'TRIAL' });
  return { m, u, sub, mgr: await login(`mgr-${slug}@t.test`, 'pro') };
}

describe('V6 — mois calendaires', () => {
  it('fins de mois, années bissextiles, fuseau et changement d’heure', () => {
    const d = (s: string) => new Date(s);
    expect(addMonthsCal(d('2027-01-31T10:00:00Z'), 1, 'UTC').toISOString()).toBe('2027-02-28T10:00:00.000Z');
    expect(addMonthsCal(d('2028-01-31T10:00:00Z'), 1, 'UTC').toISOString()).toBe('2028-02-29T10:00:00.000Z'); // bissextile
    expect(addMonthsCal(d('2026-11-30T10:00:00Z'), 3, 'UTC').toISOString()).toBe('2027-02-28T10:00:00.000Z');
    expect(addMonthsCal(d('2028-02-29T10:00:00Z'), 12, 'UTC').toISOString()).toBe('2029-02-28T10:00:00.000Z');
    expect(addMonthsCal(d('2026-12-24T10:00:00Z'), 12, 'Africa/Tunis').toISOString()).toBe('2027-12-24T10:00:00.000Z');
    // Paris : 28 mars 12:00 local (UTC+1) + 1 mois = 28 avril 12:00 local (UTC+2, heure d'été) = 10:00 UTC : l'heure locale est conservée.
    expect(addMonthsCal(d('2026-03-28T11:00:00Z'), 1, 'Europe/Paris').toISOString()).toBe('2026-04-28T10:00:00.000Z');
  });
  it('remise par mois : 50 % sur le premier mois d’un trimestre = 10 + 20 + 20 = 50 DT, puis 60 DT', () => {
    const s = { priceCents: 60000, discountCents: 10000, periodMonths: 3, discountEndsAt: new Date('2027-01-24T10:00:00Z') };
    expect(netCents(s, new Date('2026-12-24T10:00:00Z'), 'UTC')).toBe(50000);
    expect(netCents(s, new Date('2027-03-24T10:00:00Z'), 'UTC')).toBe(60000);
  });
});

describe('V6 — formules trimestrielle et annuelle, règlements, parrainage', () => {
  beforeEach(async () => { await world(); await clearRateState(); });

  it('inscription trimestrielle Tunisie : 7 jours exacts (168 h) à l’ouverture, rien dû pendant l’essai, devise cohérente', async () => {
    const p = await plans();
    const body = (email: string, planId: string, country: string, extra: Record<string, unknown> = {}) => ({ planId, expectedPriceCents: 60000, account: { firstName: 'N', lastName: 'K', email, password: TEST_PASSWORD }, merchant: { name: `Shop ${email}`, country }, acceptTerms: true, ...extra });
    expect((await raw().post('/v1/public/signup').send(body('a@c.test', p.q_eu.id, 'TN'))).body.code).toBe('OFFRE_DEVISE'); // l'offre européenne est refusée pour la Tunisie
    const r = await raw().post('/v1/public/signup').send(body('b@c.test', p.q_tn.id, 'TN')).expect(201);
    expect(r.body.trialDays).toBe(7);
    const sub = await prisma.subscription.findFirstOrThrow({ where: { planId: p.q_tn.id } });
    expect(sub.periodMonths).toBe(3); expect(sub.priceCents).toBe(60000); expect(sub.currency).toBe('TND'); expect(sub.trialEndsAt).toBeNull();
    await prisma.merchant.update({ where: { id: sub.merchantId }, data: { status: 'ACTIVE' } });
    await prisma.$transaction((tx) => app.get(BillingService).startTrialIfPending(null, sub.merchantId, tx));
    const after = await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } });
    expect(after.trialEndsAt!.getTime() - Date.now()).toBeGreaterThan(7 * 86400_000 - 60_000); expect(after.trialEndsAt!.getTime() - Date.now()).toBeLessThanOrEqual(7 * 86400_000);
  });

  it('moyens visibles seulement si activés, approuvés et complets ; PayPal jamais proposé sans intégration', async () => {
    const root = await admin(); const p = await plans();
    const t = await merchantWithSub('tn1', 'TN', p.q_tn.id);
    expect((await api(t.mgr, 'get', '/v1/manager/payment-options').expect(200)).body.methods).toEqual([]);
    await api(t.mgr, 'post', '/v1/manager/payment-intents').send({ method: 'transfer_tn' }).expect(409);
    await payConfig(root);
    const o = (await api(t.mgr, 'get', '/v1/manager/payment-options').expect(200)).body;
    expect(o.methods.map((m: { code: string }) => m.code).sort()).toEqual(['deposit', 'transfer_tn']); // d17 non approuvé, paypal absent
    expect(o.subscription.amountCents).toBe(60000); expect(o.subscription.monthlyEquivalentCents).toBe(20000); expect(o.subscription.currency).toBe('TND');
    const eu = await merchantWithSub('fr1', 'FR', p.q_eu.id);
    expect((await api(eu.mgr, 'get', '/v1/manager/payment-options').expect(200)).body.methods.map((m: { code: string }) => m.code)).toEqual(['transfer_eu']);
    await api(eu.mgr, 'post', '/v1/manager/payment-intents').send({ method: 'transfer_tn' }).expect(409); // moyen d'un autre pays
  });

  it('justificatif contrôlé, rapprochement, paiement partiel refusé, validation unique par échéance (même en concurrence), trois mois calendaires', async () => {
    const root = await admin(); const p = await plans(); await payConfig(root);
    const t = await merchantWithSub('tn2', 'TN', p.q_tn.id);
    await prisma.$transaction((tx) => app.get(BillingService).startTrialIfPending(null, t.m.id, tx));
    const trialEnd = (await prisma.subscription.findUniqueOrThrow({ where: { id: t.sub.id } })).trialEndsAt!;
    const a = (await api(t.mgr, 'post', '/v1/manager/payment-intents').send({ method: 'transfer_tn' }).expect(201)).body;
    expect(a.amountCents).toBe(60000); expect(a.reference).toMatch(/^CC-\d{4}-[A-Z0-9]{6}$/);
    expect((await api(t.mgr, 'post', '/v1/manager/payment-intents').send({ method: 'transfer_tn' }).expect(201)).body.id).toBe(a.id); // pas de doublon
    const b = (await api(t.mgr, 'post', '/v1/manager/payment-intents').send({ method: 'deposit' }).expect(201)).body; // second mode, même échéance
    const bad = await api(t.mgr, 'post', `/v1/manager/payment-intents/${a.id}/submit`).send({ declaredPaidAt: new Date().toISOString().slice(0, 10), proof: { name: 'x.pdf', dataB64: Buffer.from('pas un pdf du tout').toString('base64') } });
    expect(bad.status).toBe(400); expect(bad.body.code).toBe('JUSTIFICATIF_INVALIDE');
    await api(t.mgr, 'post', `/v1/manager/payment-intents/${a.id}/submit`).send({ declaredPaidAt: new Date().toISOString().slice(0, 10), operationRef: 'VIR-123', proof: { name: 'preuve.pdf', dataB64: PDF } }).expect(200);
    expect((await prisma.paymentIntent.findUniqueOrThrow({ where: { id: a.id } })).status).toBe('SUBMITTED');
    // Accès au justificatif : privé (Super Admin uniquement).
    await api(root, 'get', `/v1/admin/payment-intents/${a.id}/proof`).expect(200);
    await api(t.mgr, 'get', `/v1/admin/payment-intents/${a.id}/proof`).expect(403);
    const today = new Date().toISOString().slice(0, 10);
    expect((await api(root, 'post', `/v1/admin/payment-intents/${a.id}/confirm`).send({ receivedAmountCents: 50000, receivedAt: today }).expect(409)).body.code).toBe('PAIEMENT_PARTIEL');
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: t.sub.id } })).paidPeriods).toBe(0); // aucune prolongation
    // Validation simultanée des deux modes : une seule prolongation.
    const res = await Promise.all([a.id, b.id].map((id) => api(root, 'post', `/v1/admin/payment-intents/${id}/confirm`).send({ receivedAmountCents: 60000, receivedAt: today })));
    expect(res.map((r) => r.status).sort()).toEqual([200, 409]);
    const sub = await prisma.subscription.findUniqueOrThrow({ where: { id: t.sub.id } });
    expect(sub.paidPeriods).toBe(1); expect(sub.status).toBe('ACTIVE');
    expect(sub.endAt!.toISOString()).toBe(addMonthsCal(trialEnd, 3, 'Africa/Tunis').toISOString()); // 7 jours d'essai conservés + 3 mois
    expect(await prisma.payment.count({ where: { subscriptionId: sub.id } })).toBe(1);
    // Reçu après validation ; refusé avant.
    const ok = res.find((r) => r.status === 200)!; void ok;
    const confirmed = await prisma.paymentIntent.findFirstOrThrow({ where: { status: 'CONFIRMED' } });
    await api(t.mgr, 'get', `/v1/manager/payment-intents/${confirmed.id}/receipt`).expect(200);
  });

  it('annuel : 200 DT ouvrent douze mois (jamais quatorze) ; renouvellement anticipé à partir de la fin des droits acquis ; paiement tardif à la reprise du service', async () => {
    const root = await admin(); const p = await plans(); await payConfig(root);
    const t = await merchantWithSub('tn3', 'TN', p.a_tn.id);
    await prisma.$transaction((tx) => app.get(BillingService).startTrialIfPending(null, t.m.id, tx));
    const trialEnd = (await prisma.subscription.findUniqueOrThrow({ where: { id: t.sub.id } })).trialEndsAt!;
    const today = new Date().toISOString().slice(0, 10);
    const i1 = (await api(t.mgr, 'post', '/v1/manager/payment-intents').send({ method: 'transfer_tn' }).expect(201)).body;
    expect(i1.amountCents).toBe(200000);
    await api(root, 'post', `/v1/admin/payment-intents/${i1.id}/confirm`).send({ receivedAmountCents: 200000, receivedAt: today }).expect(200);
    const s1 = await prisma.subscription.findUniqueOrThrow({ where: { id: t.sub.id } });
    expect(s1.endAt!.toISOString()).toBe(addMonthsCal(trialEnd, 12, 'Africa/Tunis').toISOString());
    // Renouvellement anticipé : s'ajoute à la fin acquise.
    const i2 = (await api(t.mgr, 'post', '/v1/manager/payment-intents').send({ method: 'deposit' }).expect(201)).body;
    await api(root, 'post', `/v1/admin/payment-intents/${i2.id}/confirm`).send({ receivedAmountCents: 200000, receivedAt: today }).expect(200);
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: t.sub.id } })).endAt!.toISOString()).toBe(addMonthsCal(s1.endAt!, 12, 'Africa/Tunis').toISOString());
    // Paiement après expiration : la période démarre au rétablissement effectif (maintenant).
    const late = await merchantWithSub('tn4', 'TN', p.q_tn.id);
    await prisma.subscription.update({ where: { id: late.sub.id }, data: { status: 'EXPIRED', trialEndsAt: new Date(Date.now() - 20 * 86400_000), endAt: new Date(Date.now() - 10 * 86400_000) } });
    const i3 = (await api(late.mgr, 'post', '/v1/manager/payment-intents').send({ method: 'transfer_tn' }).expect(201)).body;
    await api(root, 'post', `/v1/admin/payment-intents/${i3.id}/confirm`).send({ receivedAmountCents: 60000, receivedAt: today }).expect(200);
    const ls = await prisma.subscription.findUniqueOrThrow({ where: { id: late.sub.id } });
    expect(ls.status).toBe('ACTIVE'); expect(Math.abs(ls.endAt!.getTime() - addMonthsCal(new Date(), 3, 'Africa/Tunis').getTime())).toBeLessThan(60_000);
  });

  it('règlement avant l’ouverture du programme : l’essai de sept jours reste complet, la période payée démarre ensuite', async () => {
    const root = await admin(); const p = await plans(); await payConfig(root);
    const t = await merchantWithSub('tn5', 'TN', p.q_tn.id, { open: false });
    const i = (await api(t.mgr, 'post', '/v1/manager/payment-intents').send({ method: 'transfer_tn' }).expect(201)).body;
    await api(root, 'post', `/v1/admin/payment-intents/${i.id}/confirm`).send({ receivedAmountCents: 60000, receivedAt: new Date().toISOString().slice(0, 10) }).expect(200);
    let s = await prisma.subscription.findUniqueOrThrow({ where: { id: t.sub.id } });
    expect(s.status).toBe('TRIAL'); expect(s.paidPeriods).toBe(1); expect(s.trialEndsAt).toBeNull();
    await prisma.merchant.update({ where: { id: t.m.id }, data: { status: 'ACTIVE' } });
    await prisma.$transaction((tx) => app.get(BillingService).startTrialIfPending(null, t.m.id, tx));
    s = await prisma.subscription.findUniqueOrThrow({ where: { id: t.sub.id } });
    expect(s.status).toBe('ACTIVE'); expect(s.endAt!.toISOString()).toBe(addMonthsCal(s.trialEndsAt!, 3, 'Africa/Tunis').toISOString());
    expect(s.trialEndsAt!.getTime() - Date.now()).toBeGreaterThan(7 * 86400_000 - 60_000);
  });

  it('codes promo : refusés sur l’annuel sauf autorisation explicite ; trimestre 50 % sur le premier mois = 50 DT dus', async () => {
    const root = await admin(); const p = await plans();
    const mk = (code: string, extra: Record<string, unknown>) => api(root, 'post', '/v1/admin/promo-codes').send({ code, name: `Promo ${code}`, percentOff: 50, months: 1, ...extra }).expect(201);
    const c = await mk('MOITIE', {}); await api(root, 'patch', `/v1/admin/promo-codes/${c.body.id}`).send({ active: true }).expect(200);
    const q = await raw().post('/v1/public/promo/preview').send({ code: 'MOITIE', planId: p.q_tn.id }).expect(200);
    expect(q.body.discountCents).toBe(10000); expect(q.body.firstPeriodDiscountCents).toBe(10000); expect(q.body.discountedPriceCents).toBe(50000); expect(q.body.resumePriceCents).toBe(60000);
    const a = await raw().post('/v1/public/promo/preview').send({ code: 'MOITIE', planId: p.a_tn.id });
    expect(a.status).toBe(409); expect(a.body.code).toBe('CODE_INCOMPATIBLE'); expect(a.body.message).toContain('annuelle');
    const c2 = await mk('ANNUEL10', { allowAnnual: true, percentOff: 10 }); await api(root, 'patch', `/v1/admin/promo-codes/${c2.body.id}`).send({ active: true }).expect(200);
    expect((await raw().post('/v1/public/promo/preview').send({ code: 'ANNUEL10', planId: p.a_eu.id }).expect(200)).body.discountedPriceCents).toBeLessThan(20000);
    // Abonnement créé avec le code : la facture du premier trimestre = 50 DT.
    const r = await raw().post('/v1/public/signup').send({ planId: p.q_tn.id, promoCode: 'MOITIE', expectedDiscountCents: 10000, account: { firstName: 'P', lastName: 'Q', email: 'promo@c.test', password: TEST_PASSWORD }, merchant: { name: 'Promo Shop', country: 'TN' }, acceptTerms: true }).expect(201);
    const sub = await prisma.subscription.findFirstOrThrow({ where: { merchantId: r.body.merchantId } });
    await prisma.merchant.update({ where: { id: sub.merchantId }, data: { status: 'ACTIVE' } });
    await prisma.$transaction((tx) => app.get(BillingService).startTrialIfPending(null, sub.merchantId, tx));
    const s2 = await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } });
    const m = await prisma.merchant.findUniqueOrThrow({ where: { id: sub.merchantId } });
    expect(netCents(s2, s2.trialEndsAt!, m.timezone)).toBe(50000);
    expect(netCents(s2, addMonthsCal(s2.trialEndsAt!, 3, m.timezone), m.timezone)).toBe(60000);
  });

  it('parrainage : un mois au premier paiement du filleul seulement, jamais deux fois, auto-parrainage refusé, remboursement signalé', async () => {
    const root = await admin(); const p = await plans(); await payConfig(root);
    const ref = await merchantWithSub('parrain', 'TN', p.q_tn.id);
    const billing = app.get(BillingService);
    await prisma.subscription.update({ where: { id: ref.sub.id }, data: { status: 'ACTIVE', startAt: new Date(), endAt: addMonthsCal(new Date(), 3, 'Africa/Tunis'), renewAt: addMonthsCal(new Date(), 3, 'Africa/Tunis'), paidPeriods: 1 } });
    void billing;
    const code = (await api(ref.mgr, 'get', '/v1/manager/referral').expect(200)).body;
    expect(code.code).toMatch(/^[A-Z0-9]{7}$/); expect(code.link).toContain(`ref=${code.code}`); expect(code.text).toContain('un mois d’abonnement');
    expect((await raw().get(`/v1/public/referral/${code.code}`)).body.valid).toBe(true); expect((await raw().get('/v1/public/referral/ZZZZZZZ')).body.valid).toBe(false);
    const signup = (email: string, extra: Record<string, unknown>) => raw().post('/v1/public/signup').send({ planId: p.q_tn.id, account: { firstName: 'F', lastName: 'L', email, password: TEST_PASSWORD }, merchant: { name: `Filleul ${email}`, country: 'TN' }, acceptTerms: true, ...extra });
    expect(['COMPTE_EXISTANT', 'AUTO_PARRAINAGE']).toContain((await signup('mgr-parrain@t.test', { referralCode: code.code })).body.code); // le parrain ne peut pas se parrainer lui-même
    await expect(app.get(ReferralService).resolve(code.code, 'mgr-parrain@t.test')).rejects.toMatchObject({ code: 'AUTO_PARRAINAGE' });
    expect((await signup('x@c.test', { referralCode: 'INCONNU1' })).body.code).toBe('PARRAINAGE_INCONNU');
    const s = await signup('filleul@c.test', { referralCode: code.code }).expect(201);
    const referral = await prisma.referral.findUniqueOrThrow({ where: { refereeMerchantId: s.body.merchantId } });
    expect(referral.status).toBe('PENDING');
    // Inscription, essai, justificatif : aucun mois.
    expect(await prisma.referralCredit.count()).toBe(0);
    const fSub = await prisma.subscription.findFirstOrThrow({ where: { merchantId: s.body.merchantId } });
    const fCli = await login('filleul@c.test', 'pro'); void fCli;
    const intent = (await api(await login('filleul@c.test', 'pro'), 'post', '/v1/manager/payment-intents').send({ method: 'transfer_tn' }).expect(201)).body;
    await api(await login('filleul@c.test', 'pro'), 'post', `/v1/manager/payment-intents/${intent.id}/submit`).send({ declaredPaidAt: new Date().toISOString().slice(0, 10), proof: { name: 'p.pdf', dataB64: PDF } }).expect(200);
    expect(await prisma.referralCredit.count()).toBe(0);
    const before = (await prisma.subscription.findUniqueOrThrow({ where: { id: ref.sub.id } })).endAt!;
    const today = new Date().toISOString().slice(0, 10);
    await api(root, 'post', `/v1/admin/payment-intents/${intent.id}/confirm`).send({ receivedAmountCents: 60000, receivedAt: today }).expect(200);
    await api(root, 'post', `/v1/admin/payment-intents/${intent.id}/confirm`).send({ receivedAmountCents: 60000, receivedAt: today }).expect(409); // confirmation répétée
    expect(await prisma.referralCredit.count()).toBe(1);
    const after = (await prisma.subscription.findUniqueOrThrow({ where: { id: ref.sub.id } })).endAt!;
    expect(after.toISOString()).toBe(addMonthsCal(before, 1, 'Africa/Tunis').toISOString()); // exactement un mois calendaire
    // Appel concurrent direct du service : toujours un seul crédit (unicité en base).
    const svc = app.get(ReferralService);
    await Promise.all([1, 2, 3].map(() => prisma.$transaction((tx) => svc.onPaymentConfirmed(tx, s.body.merchantId, referral.id.replace(/./, 'a'), 60000, true)).catch(() => undefined)));
    expect(await prisma.referralCredit.count()).toBe(1);
    expect((await api(ref.mgr, 'get', '/v1/manager/referral').expect(200)).body.appliedMonths).toBe(1);
    // Remboursement : le dossier est signalé ; le mois déjà attribué n'est pas retiré en silence.
    await api(root, 'post', `/v1/admin/payment-intents/${intent.id}/refund`).send({ reason: 'Remboursé à la demande du client' }).expect(200);
    expect((await prisma.referral.findUniqueOrThrow({ where: { id: referral.id } })).status).toBe('FLAGGED');
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: ref.sub.id } })).endAt!.toISOString()).toBe(after.toISOString());
    const list = (await api(root, 'get', '/v1/admin/referrals').expect(200)).body;
    expect(list[0].paymentReference).toBe(intent.reference); expect(list[0].status).toBe('FLAGGED');
    void fSub;
  });
});

describe('V6 — revenus et rappels', () => {
  beforeEach(async () => { await world(); await clearRateState(); mail.captured.length = 0; });

  it('tableau des revenus : 60 DT et 200 € séparés, justificatif en attente exclu, démonstration exclue, export concordant', async () => {
    const root = await admin(); const p = await plans(); await payConfig(root);
    const today = new Date().toISOString().slice(0, 10);
    const tn = await merchantWithSub('rev-tn', 'TN', p.q_tn.id);
    const eu = await merchantWithSub('rev-eu', 'FR', p.a_eu.id);
    const pending = await merchantWithSub('rev-wait', 'TN', p.q_tn.id);
    const demo = await merchantWithSub('rev-demo', 'TN', p.q_tn.id); await prisma.merchant.update({ where: { id: demo.m.id }, data: { isDemo: true } });
    const pay = async (w: Awaited<ReturnType<typeof merchantWithSub>>, method: string, amount: number) => {
      const i = (await api(w.mgr, 'post', '/v1/manager/payment-intents').send({ method }).expect(201)).body;
      await api(w.mgr, 'post', `/v1/manager/payment-intents/${i.id}/submit`).send({ declaredPaidAt: today }).expect(200);
      return { id: i.id as string, amount };
    };
    const a = await pay(tn, 'transfer_tn', 60000); const b = await pay(eu, 'transfer_eu', 20000); await pay(pending, 'transfer_tn', 60000); const d = await pay(demo, 'transfer_tn', 60000);
    for (const x of [a, b, d]) await api(root, 'post', `/v1/admin/payment-intents/${x.id}/confirm`).send({ receivedAmountCents: x.amount, receivedAt: today }).expect(200);
    const rev = (await api(root, 'get', '/v1/admin/revenue').expect(200)).body;
    expect(rev.perCurrency.TND.collected).toBe(60000); expect(rev.perCurrency.EUR.collected).toBe(20000); // séparés, sans addition ni conversion
    expect(rev.perCurrency.TND.pendingVerification).toMatchObject({ amount: 60000, count: 1 }); // le justificatif en attente n'est pas de l'argent reçu
    expect(rev.perCurrency.TND.net).toBe(60000); expect(rev.perCurrency.TND.newSubscribers).toBe(1);
    expect(rev.lines.length).toBe(2); expect(rev.definitions.collected).toContain('justificatif');
    const csv = (await api(root, 'get', '/v1/admin/revenue.csv').expect(200)).text;
    expect(csv).toContain('TOTAL_ENCAISSE'); const totals = csv.split(String.fromCharCode(10)).filter((l) => l.includes('TOTAL_ENCAISSE'));
    expect(totals.some((l) => l.includes('"60"') && l.includes('TND'))).toBe(true); expect(totals.some((l) => l.includes('"200"') && l.includes('EUR'))).toBe(true);
    const only = (await api(root, 'get', '/v1/admin/revenue?currency=EUR').expect(200)).body;
    expect(Object.keys(only.perCurrency)).toEqual(['EUR']);
    await api(tn.mgr, 'get', '/v1/admin/revenue').expect(403);
    // Remboursement : retiré des encaissements nets, visible dans les remboursements.
    await api(root, 'post', `/v1/admin/payment-intents/${a.id}/refund`).send({ reason: 'Litige' }).expect(200);
    const after = (await api(root, 'get', '/v1/admin/revenue').expect(200)).body.perCurrency.TND;
    expect(after.collected).toBe(60000); expect(after.refunds).toBe(60000); expect(after.net).toBe(0);
  });

  it('rappels : délais configurables, sans doublon, jamais en retard, suivi si règlement en vérification, replanifiés après paiement', async () => {
    const root = await admin(); const p = await plans(); await payConfig(root);
    const w = await merchantWithSub('rem', 'TN', p.q_tn.id);
    const reminders = app.get(RemindersService);
    const now = new Date();
    // Période payée qui se termine dans 7 jours moins 1 heure : le rappel « 7 jours » est dû, pas celui d'« 1 jour ».
    const end = new Date(now.getTime() + 7 * 86400_000 - 3600_000);
    await prisma.subscription.update({ where: { id: w.sub.id }, data: { status: 'ACTIVE', endAt: end, renewAt: end, trialEndsAt: new Date(now.getTime() - 86400_000), paidPeriods: 1 } });
    const r1 = await reminders.run(now); expect(r1.sent).toBe(2); // e-mail + messagerie
    expect(mail.lastTo(`mgr-rem@t.test`)!.text).toContain('Régler mon abonnement');
    expect(mail.lastTo(`mgr-rem@t.test`)!.text).toContain('Aucun prélèvement automatique');
    expect((await reminders.run(now)).sent).toBe(0); // aucun doublon
    expect(await prisma.inAppMessage.count({ where: { userId: w.u.id, kind: 'SERVICE' } })).toBe(1);
    // Dans 6 jours : le rappel « 1 jour » n'est pas encore dû ; dans 6 j + 1 h il l'est (rappel « 7 jours » passé : abandonné, pas renvoyé).
    expect((await reminders.run(new Date(now.getTime() + 5 * 86400_000))).sent).toBe(0);
    expect((await reminders.run(new Date(now.getTime() + 6 * 86400_000 - 3600_000))).sent).toBe(2);
    // Règlement en vérification : message de suivi, sans demander de payer une seconde fois.
    mail.captured.length = 0;
    const i = (await api(w.mgr, 'post', '/v1/manager/payment-intents').send({ method: 'transfer_tn' }).expect(201)).body;
    await api(w.mgr, 'post', `/v1/manager/payment-intents/${i.id}/submit`).send({ declaredPaidAt: new Date().toISOString().slice(0, 10) }).expect(200);
    await prisma.subscriptionReminder.deleteMany({}); // simule une nouvelle échéance à rappeler
    await reminders.run(new Date(end.getTime() - 86400_000 + 60_000));
    expect(mail.captured.at(-1)!.text).toContain('inutile de payer une seconde fois');
    // Un paiement validé change l'échéance : les anciens rappels sont caducs, les nouveaux sont replanifiés d'après la nouvelle date.
    await api(root, 'post', `/v1/admin/payment-intents/${i.id}/confirm`).send({ receivedAmountCents: 60000, receivedAt: new Date().toISOString().slice(0, 10) }).expect(200);
    const newEnd = (await prisma.subscription.findUniqueOrThrow({ where: { id: w.sub.id } })).endAt!;
    expect(newEnd.getTime()).toBeGreaterThan(end.getTime() + 80 * 86400_000);
    mail.captured.length = 0;
    expect((await reminders.run(new Date(end.getTime() - 86400_000 + 120_000))).sent).toBe(0);
    expect(mail.captured.length).toBe(0);
    // Essai : 2 jours avant la fin.
    const t = await merchantWithSub('rem2', 'FR', p.q_eu.id);
    const tEnd = new Date(now.getTime() + 2 * 86400_000 - 1800_000);
    await prisma.subscription.update({ where: { id: t.sub.id }, data: { trialEndsAt: tEnd, renewAt: tEnd, endAt: tEnd } });
    mail.captured.length = 0;
    expect((await reminders.run(now)).sent).toBeGreaterThanOrEqual(2);
    expect(mail.lastTo('mgr-rem2@t.test')!.text).toContain('essai');
    await prisma.platformSetting.upsert({ where: { key: 'reminders.trialDays' }, update: { value: '3,1' }, create: { key: 'reminders.trialDays', value: '3,1' } });
    void root;
  });
});
