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
type Admin = Awaited<ReturnType<typeof admin>>;
const today = () => new Date().toISOString().slice(0, 10);

async function plans() {
  const mk = (code: string, periodMonths: number, currency: 'TND' | 'EUR', priceCents: number) =>
    prisma.plan.create({ data: { code, name: periodMonths === 12 ? 'Annuelle' : 'Trimestrielle', interval: periodMonths === 12 ? 'YEARLY' : 'MONTHLY', periodMonths, priceCents, currency, trialDays: 7 } });
  return { q_tn: await mk('trimestriel-tn', 3, 'TND', 60000), a_tn: await mk('annuel-tn', 12, 'TND', 200000), q_eu: await mk('trimestriel-eu', 3, 'EUR', 6000), a_eu: await mk('annuel-eu', 12, 'EUR', 20000) };
}
/** Commerçant avec abonnement d'essai de la formule donnée (programme ouvert sauf indication contraire). */
async function merchantWithSub(slug: string, country: 'TN' | 'FR', planId: string, opts: { open?: boolean } = {}) {
  const m = await prisma.merchant.create({ data: { slug, name: `Shop ${slug}`, country, timezone: country === 'TN' ? 'Africa/Tunis' : 'Europe/Paris', status: opts.open === false ? 'PREPARATION' : 'ACTIVE', offerText: 'x', termsText: 'y', program: { create: { threshold: 10, rewardLabel: 'r', eligibilityText: 'e', activatedAt: new Date() } } } });
  const u = await mkMember(m.id, `mgr-${slug}@t.test`, 'MANAGER');
  const sub = await app.get(BillingService).create(null, m.id, { planId, status: 'TRIAL' });
  return { m, u, sub, mgr: await login(`mgr-${slug}@t.test`, 'pro') };
}
/** Enregistrement MANUEL d'un règlement reçu hors site (seule voie de prolongation) : l'échéance affichée est celle qui est validée. */
async function record(root: Admin, subId: string, amountCents: number, extra: Record<string, unknown> = {}) {
  const due = (await api(root, 'get', `/v1/admin/subscriptions/${subId}/due`).expect(200)).body;
  return api(root, 'post', `/v1/admin/subscriptions/${subId}/payments`).send({ amountCents, method: 'TRANSFER', paidAt: today(), expectedPeriodNo: due.periodNo, ...extra });
}
const startTrial = (merchantId: string) => prisma.$transaction((tx) => app.get(BillingService).startTrialIfPending(null, merchantId, tx));

describe('V6 — mois calendaires', () => {
  it('fins de mois, années bissextiles, fuseau et changement d’heure', () => {
    const d = (s: string) => new Date(s);
    expect(addMonthsCal(d('2027-01-31T10:00:00Z'), 1, 'UTC').toISOString()).toBe('2027-02-28T10:00:00.000Z');
    expect(addMonthsCal(d('2028-01-31T10:00:00Z'), 1, 'UTC').toISOString()).toBe('2028-02-29T10:00:00.000Z');
    expect(addMonthsCal(d('2026-11-30T10:00:00Z'), 3, 'UTC').toISOString()).toBe('2027-02-28T10:00:00.000Z');
    expect(addMonthsCal(d('2028-02-29T10:00:00Z'), 12, 'UTC').toISOString()).toBe('2029-02-28T10:00:00.000Z');
    expect(addMonthsCal(d('2026-12-24T10:00:00Z'), 12, 'Africa/Tunis').toISOString()).toBe('2027-12-24T10:00:00.000Z');
    expect(addMonthsCal(d('2026-03-28T11:00:00Z'), 1, 'Europe/Paris').toISOString()).toBe('2026-04-28T10:00:00.000Z');
  });
  it('remise par mois : 50 % sur le premier mois d’un trimestre = 10 + 20 + 20 = 50 DT, puis 60 DT', () => {
    const s = { priceCents: 60000, discountCents: 10000, periodMonths: 3, discountEndsAt: new Date('2027-01-24T10:00:00Z') };
    expect(netCents(s, new Date('2026-12-24T10:00:00Z'), 'UTC')).toBe(50000);
    expect(netCents(s, new Date('2027-03-24T10:00:00Z'), 'UTC')).toBe(60000);
  });
});

describe('V6 — règlement HORS SITE : parcours en ligne fermés, enregistrement manuel unique par échéance', () => {
  beforeEach(async () => { await world(); await clearRateState(); });

  it('inscription trimestrielle Tunisie : 7 jours exacts (168 h) à l’ouverture, rien dû pendant l’essai, devise cohérente', async () => {
    const p = await plans();
    const body = (email: string, planId: string, country: string) => ({ planId, expectedPriceCents: 60000, account: { firstName: 'N', lastName: 'K', email, password: TEST_PASSWORD }, merchant: { name: `Shop ${email}`, country }, acceptTerms: true });
    expect((await raw().post('/v1/public/signup').send(body('a@c.test', p.q_eu.id, 'TN'))).body.code).toBe('OFFRE_DEVISE');
    const r = await raw().post('/v1/public/signup').send(body('b@c.test', p.q_tn.id, 'TN')).expect(201);
    expect(r.body.trialDays).toBe(7);
    const sub = await prisma.subscription.findFirstOrThrow({ where: { planId: p.q_tn.id } });
    expect(sub.periodMonths).toBe(3); expect(sub.priceCents).toBe(60000); expect(sub.currency).toBe('TND'); expect(sub.trialEndsAt).toBeNull();
    await prisma.merchant.update({ where: { id: sub.merchantId }, data: { status: 'ACTIVE' } });
    await startTrial(sub.merchantId);
    const after = await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } });
    expect(after.trialEndsAt!.getTime() - Date.now()).toBeGreaterThan(7 * 86400_000 - 60_000); expect(after.trialEndsAt!.getTime() - Date.now()).toBeLessThanOrEqual(7 * 86400_000);
  });

  it('plus aucune création de règlement, justificatif, choix de formule ni PayPal/D17 côté commerçant : 410 avec le contact WhatsApp, aucune donnée créée', async () => {
    const p = await plans();
    const t = await merchantWithSub('tn1', 'TN', p.q_tn.id);
    const before = { intents: await prisma.paymentIntent.count(), payments: await prisma.payment.count(), invoices: await prisma.invoice.count(), sub: await prisma.subscription.findUniqueOrThrow({ where: { id: t.sub.id } }) };
    const gone = [
      await api(t.mgr, 'get', '/v1/manager/payment-options'), await api(t.mgr, 'post', '/v1/manager/payment-intents').send({ method: 'transfer_tn' }),
      await api(t.mgr, 'post', `/v1/manager/payment-intents/${'00000000-0000-4000-8000-000000000000'}/submit`).send({ declaredPaidAt: today() }),
      await api(t.mgr, 'post', `/v1/manager/payment-intents/${'00000000-0000-4000-8000-000000000000'}/cancel`), await api(t.mgr, 'post', '/v1/manager/subscription/next-plan').send({ planId: p.a_tn.id }),
    ];
    for (const r of gone) { expect(r.status).toBe(410); expect(r.body.code).toBe('PAIEMENT_HORS_SITE'); expect(r.body.whatsapp).toBe('https://wa.me/21653506014'); }
    expect({ intents: await prisma.paymentIntent.count(), payments: await prisma.payment.count(), invoices: await prisma.invoice.count() }).toEqual({ intents: before.intents, payments: before.payments, invoices: before.invoices });
    const after = await prisma.subscription.findUniqueOrThrow({ where: { id: t.sub.id } });
    expect(after.planId).toBe(before.sub.planId); expect(after.periodMonths).toBe(before.sub.periodMonths); expect(after.endAt).toEqual(before.sub.endAt); // un contrat reste inchangé
    // L'espace pro ne détaille plus de moyen de paiement : seuls pays, reçus et contrat réel sont exposés.
    const mine = (await api(t.mgr, 'get', '/v1/manager/subscription').expect(200)).body;
    expect(mine.country).toBe('TN'); expect(Array.isArray(mine.receipts)).toBe(true); expect(JSON.stringify(mine)).not.toMatch(/iban|rib|paypal/i);
  });

  it('confirmation manuelle : montant partiel refusé, excédent signalé, une seule validation par échéance même en double clic ou en concurrence, trois mois calendaires', async () => {
    const root = await admin(); const p = await plans();
    const t = await merchantWithSub('tn2', 'TN', p.q_tn.id);
    await startTrial(t.m.id);
    const trialEnd = (await prisma.subscription.findUniqueOrThrow({ where: { id: t.sub.id } })).trialEndsAt!;
    const due = (await api(root, 'get', `/v1/admin/subscriptions/${t.sub.id}/due`).expect(200)).body;
    expect(due.amountCents).toBe(60000); expect(due.periodNo).toBe(1); expect(due.currency).toBe('TND'); expect(due.periodMonths).toBe(3);
    expect((await record(root, t.sub.id, 50000)).body.code).toBe('PAIEMENT_PARTIEL');
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: t.sub.id } })).paidPeriods).toBe(0);
    expect((await record(root, t.sub.id, 70000)).body.code).toBe('PAIEMENT_EXCEDENTAIRE');
    // Double clic / deux personnes en même temps sur la MÊME échéance affichée : une seule prolongation.
    const send = () => api(root, 'post', `/v1/admin/subscriptions/${t.sub.id}/payments`).send({ amountCents: 60000, method: 'D17', paidAt: today(), reference: 'D17-42', expectedPeriodNo: 1 });
    const res = await Promise.all([send(), send(), send()]);
    expect(res.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect(res.find((r) => r.status === 409)!.body.code).toBe('ECHEANCE_DEJA_REGLEE');
    const sub = await prisma.subscription.findUniqueOrThrow({ where: { id: t.sub.id } });
    expect(sub.paidPeriods).toBe(1); expect(sub.status).toBe('ACTIVE');
    expect(sub.endAt!.toISOString()).toBe(addMonthsCal(trialEnd, 3, 'Africa/Tunis').toISOString()); // 7 jours d'essai conservés + 3 mois
    expect(await prisma.payment.count({ where: { subscriptionId: sub.id } })).toBe(1);
    expect(await prisma.invoice.count({ where: { subscriptionId: sub.id } })).toBe(1);
    const pay = await prisma.payment.findFirstOrThrow({ where: { subscriptionId: sub.id } });
    expect(pay.method).toBe('D17'); expect(pay.reference).toBe('D17-42'); expect(pay.amountCents).toBe(60000); expect(pay.currency).toBe('TND');
    const intent = await prisma.paymentIntent.findFirstOrThrow({ where: { subscriptionId: sub.id, status: 'CONFIRMED' } });
    expect(intent.periodNo).toBe(1); expect(intent.paymentId).toBe(pay.id);
    // Reçu disponible pour le commerçant après validation.
    expect((await api(t.mgr, 'get', '/v1/manager/subscription').expect(200)).body.receipts.length).toBe(1);
    await api(t.mgr, 'get', `/v1/manager/payment-intents/${intent.id}/receipt`).expect(200);
    // Excédent explicitement accepté : enregistré et signalé.
    const next = (await api(root, 'get', `/v1/admin/subscriptions/${t.sub.id}/due`).expect(200)).body;
    expect(next.periodNo).toBe(2);
    expect((await record(root, t.sub.id, 65000, { override: true })).status).toBe(201);
    expect((await prisma.paymentIntent.findFirstOrThrow({ where: { subscriptionId: sub.id, periodNo: 2 } })).anomaly).toBe('EXCEDENTAIRE');
    await api(t.mgr, 'post', '/v1/manager/payment-intents').send({ method: 'transfer_tn' }).expect(410);
  });

  it('annuel : 200 DT ouvrent douze mois (jamais quatorze) ; renouvellement à partir de la fin des droits acquis ; paiement tardif à la reprise du service', async () => {
    const root = await admin(); const p = await plans();
    const t = await merchantWithSub('tn3', 'TN', p.a_tn.id);
    await startTrial(t.m.id);
    const trialEnd = (await prisma.subscription.findUniqueOrThrow({ where: { id: t.sub.id } })).trialEndsAt!;
    expect((await api(root, 'get', `/v1/admin/subscriptions/${t.sub.id}/due`).expect(200)).body.amountCents).toBe(200000);
    await record(root, t.sub.id, 200000).then((r) => expect(r.status).toBe(201));
    const s1 = await prisma.subscription.findUniqueOrThrow({ where: { id: t.sub.id } });
    expect(s1.endAt!.toISOString()).toBe(addMonthsCal(trialEnd, 12, 'Africa/Tunis').toISOString());
    await record(root, t.sub.id, 200000).then((r) => expect(r.status).toBe(201)); // renouvellement anticipé
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: t.sub.id } })).endAt!.toISOString()).toBe(addMonthsCal(s1.endAt!, 12, 'Africa/Tunis').toISOString());
    const late = await merchantWithSub('tn4', 'TN', p.q_tn.id);
    await prisma.subscription.update({ where: { id: late.sub.id }, data: { status: 'EXPIRED', trialEndsAt: new Date(Date.now() - 20 * 86400_000), endAt: new Date(Date.now() - 10 * 86400_000) } });
    await record(root, late.sub.id, 60000).then((r) => expect(r.status).toBe(201));
    const ls = await prisma.subscription.findUniqueOrThrow({ where: { id: late.sub.id } });
    expect(ls.status).toBe('ACTIVE'); expect(Math.abs(ls.endAt!.getTime() - addMonthsCal(new Date(), 3, 'Africa/Tunis').getTime())).toBeLessThan(60_000);
  });

  it('règlement avant l’ouverture du programme : l’essai de sept jours reste complet, la période payée démarre ensuite', async () => {
    const root = await admin(); const p = await plans();
    const t = await merchantWithSub('tn5', 'TN', p.q_tn.id, { open: false });
    expect((await record(root, t.sub.id, 60000)).status).toBe(201);
    let s = await prisma.subscription.findUniqueOrThrow({ where: { id: t.sub.id } });
    expect(s.status).toBe('TRIAL'); expect(s.paidPeriods).toBe(1); expect(s.trialEndsAt).toBeNull();
    await prisma.merchant.update({ where: { id: t.m.id }, data: { status: 'ACTIVE' } });
    await startTrial(t.m.id);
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
    const r = await raw().post('/v1/public/signup').send({ planId: p.q_tn.id, promoCode: 'MOITIE', expectedDiscountCents: 10000, account: { firstName: 'P', lastName: 'Q', email: 'promo@c.test', password: TEST_PASSWORD }, merchant: { name: 'Promo Shop', country: 'TN' }, acceptTerms: true }).expect(201);
    const sub = await prisma.subscription.findFirstOrThrow({ where: { merchantId: r.body.merchantId } });
    await prisma.merchant.update({ where: { id: sub.merchantId }, data: { status: 'ACTIVE' } });
    await startTrial(sub.merchantId);
    const s2 = await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } });
    const m = await prisma.merchant.findUniqueOrThrow({ where: { id: sub.merchantId } });
    expect(netCents(s2, s2.trialEndsAt!, m.timezone)).toBe(50000);
    expect(netCents(s2, addMonthsCal(s2.trialEndsAt!, 3, m.timezone), m.timezone)).toBe(60000);
    // Le montant à confirmer est celui du contrat réel avec sa remise.
    expect((await api(root, 'get', `/v1/admin/subscriptions/${sub.id}/due`).expect(200)).body.amountCents).toBe(50000);
  });

  it('parrainage : un mois au premier règlement confirmé du filleul seulement, jamais deux fois, auto-parrainage refusé, remboursement signalé', async () => {
    const root = await admin(); const p = await plans();
    const ref = await merchantWithSub('parrain', 'TN', p.q_tn.id);
    await prisma.subscription.update({ where: { id: ref.sub.id }, data: { status: 'ACTIVE', startAt: new Date(), endAt: addMonthsCal(new Date(), 3, 'Africa/Tunis'), renewAt: addMonthsCal(new Date(), 3, 'Africa/Tunis'), paidPeriods: 1 } });
    const code = (await api(ref.mgr, 'get', '/v1/manager/referral').expect(200)).body;
    expect(code.code).toMatch(/^[A-Z0-9]{7}$/); expect(code.link).toContain(`ref=${code.code}`); expect(code.text).toContain('un mois d’abonnement');
    expect((await raw().get(`/v1/public/referral/${code.code}`)).body.valid).toBe(true); expect((await raw().get('/v1/public/referral/ZZZZZZZ')).body.valid).toBe(false);
    const signup = (email: string, extra: Record<string, unknown>) => raw().post('/v1/public/signup').send({ planId: p.q_tn.id, account: { firstName: 'F', lastName: 'L', email, password: TEST_PASSWORD }, merchant: { name: `Filleul ${email}`, country: 'TN' }, acceptTerms: true, ...extra });
    expect(['COMPTE_EXISTANT', 'AUTO_PARRAINAGE']).toContain((await signup('mgr-parrain@t.test', { referralCode: code.code })).body.code);
    await expect(app.get(ReferralService).resolve(code.code, 'mgr-parrain@t.test')).rejects.toMatchObject({ code: 'AUTO_PARRAINAGE' });
    expect((await signup('x@c.test', { referralCode: 'INCONNU1' })).body.code).toBe('PARRAINAGE_INCONNU');
    const s = await signup('filleul@c.test', { referralCode: code.code }).expect(201);
    const referral = await prisma.referral.findUniqueOrThrow({ where: { refereeMerchantId: s.body.merchantId } });
    expect(referral.status).toBe('PENDING');
    const fSub = await prisma.subscription.findFirstOrThrow({ where: { merchantId: s.body.merchantId } });
    expect(await prisma.referralCredit.count()).toBe(0); // inscription, essai, clic WhatsApp : aucun mois
    const before = (await prisma.subscription.findUniqueOrThrow({ where: { id: ref.sub.id } })).endAt!;
    expect((await record(root, fSub.id, 60000, { method: 'D17' })).status).toBe(201);
    expect((await record(root, fSub.id, 60000, { expectedPeriodNo: 1 })).status).toBe(409); // confirmation répétée de la même échéance
    expect(await prisma.referralCredit.count()).toBe(1);
    const after = (await prisma.subscription.findUniqueOrThrow({ where: { id: ref.sub.id } })).endAt!;
    expect(after.toISOString()).toBe(addMonthsCal(before, 1, 'Africa/Tunis').toISOString());
    const svc = app.get(ReferralService);
    await Promise.all([1, 2, 3].map(() => prisma.$transaction((tx) => svc.onPaymentConfirmed(tx, s.body.merchantId, referral.id.replace(/./, 'a'), 60000, true)).catch(() => undefined)));
    expect(await prisma.referralCredit.count()).toBe(1);
    expect((await api(ref.mgr, 'get', '/v1/manager/referral').expect(200)).body.appliedMonths).toBe(1);
    const intent = await prisma.paymentIntent.findFirstOrThrow({ where: { subscriptionId: fSub.id, status: 'CONFIRMED' } });
    await api(root, 'post', `/v1/admin/payment-intents/${intent.id}/refund`).send({ reason: 'Remboursé à la demande du client' }).expect(200);
    expect((await prisma.referral.findUniqueOrThrow({ where: { id: referral.id } })).status).toBe('FLAGGED');
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: ref.sub.id } })).endAt!.toISOString()).toBe(after.toISOString());
    const list = (await api(root, 'get', '/v1/admin/referrals').expect(200)).body;
    expect(list[0].paymentReference).toBe(intent.reference); expect(list[0].status).toBe('FLAGGED');
  });
});

describe('V6 — revenus et rappels', () => {
  beforeEach(async () => { await world(); await clearRateState(); mail.captured.length = 0; });

  it('tableau des revenus : 60 DT et 200 € séparés, opération à examiner exclue, démonstration exclue, export concordant', async () => {
    const root = await admin(); const p = await plans();
    const tn = await merchantWithSub('rev-tn', 'TN', p.q_tn.id);
    const eu = await merchantWithSub('rev-eu', 'FR', p.a_eu.id);
    const pending = await merchantWithSub('rev-wait', 'TN', p.q_tn.id);
    const demo = await merchantWithSub('rev-demo', 'TN', p.q_tn.id); await prisma.merchant.update({ where: { id: demo.m.id }, data: { isDemo: true } });
    expect((await record(root, tn.sub.id, 60000, { method: 'D17' })).status).toBe(201);
    expect((await record(root, eu.sub.id, 20000, { method: 'PAYPAL' })).status).toBe(201);
    expect((await record(root, demo.sub.id, 60000)).status).toBe(201);
    // Ancienne opération en attente d'examen (données historiques conservées) : jamais comptée comme de l'argent reçu.
    await prisma.paymentIntent.create({ data: { reference: 'CC-OLD-WAIT01', subscriptionId: pending.sub.id, merchantId: pending.m.id, planId: p.q_tn.id, method: 'TRANSFER', amountCents: 60000, currency: 'TND', periodMonths: 3, periodNo: 1, status: 'SUBMITTED' } });
    const rev = (await api(root, 'get', '/v1/admin/revenue').expect(200)).body;
    expect(rev.perCurrency.TND.collected).toBe(60000); expect(rev.perCurrency.EUR.collected).toBe(20000);
    expect(rev.perCurrency.TND.pendingVerification).toMatchObject({ amount: 60000, count: 1 });
    expect(rev.perCurrency.TND.net).toBe(60000); expect(rev.perCurrency.TND.newSubscribers).toBe(1);
    expect(rev.lines.length).toBe(2);
    const csv = (await api(root, 'get', '/v1/admin/revenue.csv').expect(200)).text;
    const totals = csv.split(String.fromCharCode(10)).filter((l) => l.includes('TOTAL_ENCAISSE'));
    expect(totals.some((l) => l.includes('"60"') && l.includes('TND'))).toBe(true); expect(totals.some((l) => l.includes('"200"') && l.includes('EUR'))).toBe(true);
    expect(Object.keys((await api(root, 'get', '/v1/admin/revenue?currency=EUR').expect(200)).body.perCurrency)).toEqual(['EUR']);
    await api(tn.mgr, 'get', '/v1/admin/revenue').expect(403);
    const tnIntent = await prisma.paymentIntent.findFirstOrThrow({ where: { subscriptionId: tn.sub.id, status: 'CONFIRMED' } });
    await api(root, 'post', `/v1/admin/payment-intents/${tnIntent.id}/refund`).send({ reason: 'Litige' }).expect(200);
    const after = (await api(root, 'get', '/v1/admin/revenue').expect(200)).body.perCurrency.TND;
    expect(after.collected).toBe(60000); expect(after.refunds).toBe(60000); expect(after.net).toBe(0);
  });

  it('rappels : contact WhatsApp (jamais un paiement en ligne), délais configurables, sans doublon, jamais en retard, replanifiés après règlement', async () => {
    const root = await admin(); const p = await plans();
    const w = await merchantWithSub('rem', 'TN', p.q_tn.id);
    const reminders = app.get(RemindersService);
    const now = new Date();
    const end = new Date(now.getTime() + 7 * 86400_000 - 3600_000);
    await prisma.subscription.update({ where: { id: w.sub.id }, data: { status: 'ACTIVE', endAt: end, renewAt: end, trialEndsAt: new Date(now.getTime() - 86400_000), paidPeriods: 1 } });
    expect((await reminders.run(now)).sent).toBe(2); // e-mail + messagerie
    const m = mail.lastTo('mgr-rem@t.test')!;
    expect(m.text).toContain('Contacter l’équipe sur WhatsApp'); expect(m.text).toContain('+216 53 506 014'); expect(m.text).toContain('Aucun paiement ne s’effectue sur le site');
    const link = /https:\/\/wa\.me\/(\d+)\?text=([^\s)]+)/.exec(m.text)!;
    expect(link[1]).toBe('21653506014');
    expect(decodeURIComponent(link[2])).toBe('Bonjour, je souhaite régler mon abonnement Carte et Cadeaux pour 3 mois en Tunisie. Pouvez-vous m’indiquer la marche à suivre ?');
    expect(m.text).not.toContain('/pro/abonnement'); // plus de renvoi vers un paiement en ligne
    expect((await reminders.run(now)).sent).toBe(0);
    expect(await prisma.inAppMessage.count({ where: { userId: w.u.id, kind: 'SERVICE' } })).toBe(1);
    expect((await reminders.run(new Date(now.getTime() + 5 * 86400_000))).sent).toBe(0);
    expect((await reminders.run(new Date(now.getTime() + 6 * 86400_000 - 3600_000))).sent).toBe(2);
    // Opération historique en vérification : message de suivi, sans demander de payer une seconde fois.
    mail.captured.length = 0;
    await prisma.paymentIntent.create({ data: { reference: 'CC-OLD-VERIF1', subscriptionId: w.sub.id, merchantId: w.m.id, planId: p.q_tn.id, method: 'TRANSFER', amountCents: 60000, currency: 'TND', periodMonths: 3, periodNo: 2, status: 'SUBMITTED' } });
    await prisma.subscriptionReminder.deleteMany({});
    await reminders.run(new Date(end.getTime() - 86400_000 + 60_000));
    expect(mail.captured.at(-1)!.text).toContain('inutile de payer une seconde fois');
    // Un règlement confirmé manuellement change l'échéance : les anciens rappels sont caducs.
    const due = (await api(root, 'get', `/v1/admin/subscriptions/${w.sub.id}/due`).expect(200)).body;
    expect((await api(root, 'post', `/v1/admin/subscriptions/${w.sub.id}/payments`).send({ amountCents: 60000, method: 'TRANSFER', paidAt: today(), expectedPeriodNo: due.periodNo })).status).toBe(201);
    const newEnd = (await prisma.subscription.findUniqueOrThrow({ where: { id: w.sub.id } })).endAt!;
    expect(newEnd.getTime()).toBeGreaterThan(end.getTime() + 80 * 86400_000);
    mail.captured.length = 0;
    expect((await reminders.run(new Date(end.getTime() - 86400_000 + 120_000))).sent).toBe(0);
    // Essai : l'e-mail rappelle qu'aucun paiement n'a été demandé pour démarrer et renvoie vers WhatsApp (message générique si la durée n'est pas connue).
    const t = await merchantWithSub('rem2', 'FR', p.q_eu.id);
    const tEnd = new Date(now.getTime() + 2 * 86400_000 - 1800_000);
    await prisma.subscription.update({ where: { id: t.sub.id }, data: { trialEndsAt: tEnd, renewAt: tEnd, endAt: tEnd } });
    mail.captured.length = 0;
    expect((await reminders.run(now)).sent).toBeGreaterThanOrEqual(2);
    expect(mail.lastTo('mgr-rem2@t.test')!.text).toContain('Aucun paiement n’est demandé pour le démarrer');
    expect(mail.lastTo('mgr-rem2@t.test')!.text).toContain('wa.me/21653506014');
  });
});
