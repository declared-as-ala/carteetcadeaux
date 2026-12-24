import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { app, api, joinCard, mail, prisma, startApp, stopApp, world, World } from './helpers';
import { InactivityService } from '../src/marketing/inactivity.service';
import { MarketingService } from '../src/marketing/marketing.service';
import { randomUUID } from 'node:crypto';

beforeAll(startApp);
afterAll(stopApp);

async function purchaseAt(w: World, cardId: string, at: Date, seq: number) {
  await prisma.$executeRaw`INSERT INTO loyalty_operations (id, merchant_id, card_id, actor_user_id, type, seq, stamps_before, stamps_after, rewards_avail_before, rewards_avail_after, idempotency_key, created_at)
    VALUES (${randomUUID()}::uuid, ${w.A.id}::uuid, ${cardId}::uuid, ${w.staffAUserId}::uuid, 'PURCHASE', ${seq}, ${seq - 1}, ${seq}, 0, 0, ${`seed-${randomUUID()}`}, ${at})`;
}
const daysAgo = (n: number) => new Date(Date.now() - n * 86400_000);

describe('V6 — messages adaptés à chaque commerce', () => {
  let w: World;
  beforeEach(async () => { w = await world(); mail.captured.length = 0; });
  const mk = (extra: Record<string, unknown>) => api(w.managerA, 'post', '/v1/manager/campaigns').send({ name: 'Message test', title: 'Un message de {{merchantName}}', body: 'Bonjour {{firstName}}, il ne vous reste que {{remaining}} chez {{merchantName}} pour recevoir {{reward}}.', segment: 'CARDS', channel: 'IN_APP', ...extra });

  it('message à une seule carte : consentement obligatoire, variables réelles, prénom facultatif, aucune adresse exposée', async () => {
    const a = await joinCard('msg1@c.test', w.A.slug, 'Lina'); const b = await joinCard('msg2@c.test', w.A.slug, 'Sam');
    await prisma.loyaltyCard.update({ where: { id: a.card.id }, data: { marketingConsent: true } });
    for (let i = 0; i < 9; i++) await purchaseAt(w, a.card.id, daysAgo(2), i + 1);
    await prisma.loyaltyCard.update({ where: { id: a.card.id }, data: { stampCount: 9 } });
    const aud = (await api(w.managerA, 'post', '/v1/manager/campaigns/audience').send({ segment: 'CARDS', segmentParams: { cardIds: [a.card.id, b.card.id] }, channel: 'IN_APP' }).expect(200)).body;
    expect(aud.recipients).toBe(1); expect(aud.selected).toBe(2); expect(aud.excluded.noConsent).toBe(1); // une sélection manuelle ne contourne pas le consentement
    const c = (await mk({ segmentParams: { cardIds: [a.card.id, b.card.id] } }).expect(201)).body;
    await api(w.managerA, 'post', `/v1/manager/campaigns/${c.id}/publish`).expect(200);
    const msgs = await prisma.inAppMessage.findMany({ where: { merchantId: w.A.id } });
    expect(msgs.length).toBe(1);
    expect(msgs[0].body).toBe('Bonjour Lina, il ne vous reste que un passage chez Commerce shop-a pour recevoir Un cadeau.'.replace('que un', 'que un'));
    expect(msgs[0].userId).toBe(a.card.userId);
    // Envoi répété de la même campagne : aucun doublon.
    await api(w.managerA, 'post', `/v1/manager/campaigns/${c.id}/publish`).expect(409);
    expect(await prisma.inAppMessage.count({ where: { merchantId: w.A.id } })).toBe(1);
    const rep = (await api(w.managerA, 'get', `/v1/manager/campaigns/${c.id}/report`).expect(200)).body;
    expect(rep.counts.SENT).toBe(1);
    // Prénom absent : pas de « Bonjour , ».
    await prisma.user.update({ where: { id: a.card.userId }, data: { firstName: null } });
    const c2 = (await mk({ name: 'Sans prénom', segmentParams: { cardIds: [a.card.id] } }).expect(201)).body;
    await prisma.campaignDelivery.deleteMany({}); await api(w.managerA, 'post', `/v1/manager/campaigns/${c2.id}/publish`).expect(200);
    const last = await prisma.inAppMessage.findFirstOrThrow({ where: { merchantId: w.A.id }, orderBy: { createdAt: 'desc' } });
    expect(last.body.startsWith('Bonjour, il ne vous reste')).toBe(true);
  });

  it('contenu contrôlé : variable inconnue, passage à compléter, échéance non inventée', async () => {
    const a = await joinCard('msg3@c.test', w.A.slug, 'Lina');
    await prisma.loyaltyCard.update({ where: { id: a.card.id }, data: { marketingConsent: true } });
    expect((await mk({ body: 'Bonjour {{secret}}', segmentParams: { cardIds: [a.card.id] } })).status).toBe(400);
    expect((await mk({ body: 'Bonjour [décrivez votre offre ici]', segmentParams: { cardIds: [a.card.id] } })).status).toBe(400);
    expect((await mk({ body: 'https://evil.test', segmentParams: { cardIds: [a.card.id] } })).status).toBe(400);
    const c = (await mk({ body: 'Offre valable jusqu’au {{endDate}}.', segmentParams: { cardIds: [a.card.id] } }).expect(201)).body;
    const r = await api(w.managerA, 'post', `/v1/manager/campaigns/${c.id}/publish`);
    expect(r.status).toBe(400); expect(r.body.code).toBe('ECHEANCE_MANQUANTE'); // aucune échéance inventée
    await api(w.managerA, 'patch', `/v1/manager/campaigns/${c.id}`).send({ endAt: new Date(Date.now() + 5 * 86400_000).toISOString() }).expect(200);
    await api(w.managerA, 'post', `/v1/manager/campaigns/${c.id}/publish`).expect(200);
    expect((await prisma.inAppMessage.findFirstOrThrow({ where: { merchantId: w.A.id } })).body).toMatch(/jusqu’au \d{1,2}/);
    const pv = (await api(w.managerA, 'post', '/v1/manager/campaigns/preview').send({ title: 'Salut {{firstName}}', body: 'Chez {{merchantName}}', lang: 'ar' }).expect(200)).body;
    expect(pv.dir).toBe('rtl'); expect(pv.html).toContain('dir="rtl"'); expect(pv.html).toContain('Commerce shop-a');
  });

  it('canaux : e-mail seul exclut les adresses non vérifiées ; e-mail + messagerie garde la messagerie ; QR et code de secours jamais dans un e-mail', async () => {
    const ok = await joinCard('chan-ok@c.test', w.A.slug, 'Ok'); const nv = await joinCard('chan-nv@c.test', w.A.slug, 'Nv');
    await prisma.loyaltyCard.updateMany({ where: { id: { in: [ok.card.id, nv.card.id] } }, data: { marketingConsent: true } });
    await prisma.user.update({ where: { id: nv.card.userId }, data: { emailVerifiedAt: null } });
    const ids = [ok.card.id, nv.card.id];
    const aud = (await api(w.managerA, 'post', '/v1/manager/campaigns/audience').send({ segment: 'CARDS', segmentParams: { cardIds: ids }, channel: 'EMAIL_ONLY' }).expect(200)).body;
    expect(aud.recipients).toBe(1); expect(aud.excluded.emailNotVerified).toBe(1);
    const c1 = (await mk({ channel: 'EMAIL_ONLY', segmentParams: { cardIds: ids } }).expect(201)).body;
    await api(w.managerA, 'post', `/v1/manager/campaigns/${c1.id}/publish`).expect(200);
    expect(mail.captured.map((m) => m.to)).toEqual(['chan-ok@c.test']);
    expect(await prisma.inAppMessage.count({ where: { merchantId: w.A.id } })).toBe(0); // e-mail seul : pas de messagerie
    expect(JSON.stringify(mail.captured[0])).not.toContain(ok.card.qrToken); expect(JSON.stringify(mail.captured[0])).not.toContain(ok.card.backupCode);
    expect(mail.captured[0].text).toContain('/desinscription'); // lien de désinscription
    mail.captured.length = 0;
    const c2 = (await mk({ name: 'Mixte', channel: 'EMAIL', segmentParams: { cardIds: ids } }).expect(201)).body;
    await api(w.managerA, 'post', `/v1/manager/campaigns/${c2.id}/publish`).expect(200);
    expect(mail.captured.map((m) => m.to)).toEqual(['chan-ok@c.test']); // jamais d'e-mail vers l'adresse non vérifiée
    expect(await prisma.inAppMessage.count({ where: { merchantId: w.A.id } })).toBe(2); // mais la messagerie atteint les deux
  });

  it('consentement retiré APRÈS programmation : le client n’est plus contacté ; annulation tant que l’envoi est en attente', async () => {
    const a = await joinCard('late@c.test', w.A.slug, 'Late');
    await prisma.loyaltyCard.update({ where: { id: a.card.id }, data: { marketingConsent: true } });
    const c = (await mk({ segmentParams: { cardIds: [a.card.id] } }).expect(201)).body;
    await api(w.managerA, 'post', `/v1/manager/campaigns/${c.id}/schedule`).send({ at: new Date(Date.now() + 3600_000).toISOString() }).expect(200);
    await api(w.managerA, 'post', `/v1/manager/campaigns/${c.id}/cancel`).expect(200); // annulable tant qu'en attente
    await api(w.managerA, 'post', `/v1/manager/campaigns/${c.id}/schedule`).send({ at: new Date(Date.now() + 3600_000).toISOString() }).expect(200);
    await prisma.loyaltyCard.update({ where: { id: a.card.id }, data: { marketingConsent: false } }); // retrait après programmation
    const r = await app.get(MarketingService).sendCampaign(c.id);
    expect(r.sent).toBe(0); expect(await prisma.inAppMessage.count({ where: { merchantId: w.A.id } })).toBe(0);
  });

  it('modèles personnalisables, par langue ; relance des inactifs : un seul traitement, délai 15 / 45 jours, un seul rappel par cycle', async () => {
    const tpls = (await api(w.managerA, 'get', '/v1/manager/message-templates').expect(200)).body as { key: string; lang: string }[];
    expect([...new Set(tpls.map((t) => t.key))].sort()).toEqual(['M_FREE', 'M_MISSED', 'M_NEWS', 'M_OFFER', 'M_ONE_LEFT', 'M_REWARD']);
    await api(w.managerA, 'put', '/v1/manager/message-templates/M_NEWS/fr').send({ subject: 'Nouveau', body: 'Bonjour {{firstName}}, [à compléter]' }).expect(400); // passage à compléter
    await api(w.managerA, 'put', '/v1/manager/message-templates/M_NEWS/fr').send({ subject: 'Du nouveau', body: 'Bonjour {{firstName}}, notre carte d’hiver est arrivée.' }).expect(200);
    await api(w.managerA, 'post', '/v1/manager/message-templates/M_NEWS/fr/publish').expect(200);
    await api(w.managerA, 'get', '/v1/admin/email-templates').expect(403);
    // Relance unifiée : l'ancienne automatisation « inactifs » est gérée ailleurs.
    expect((await api(w.managerA, 'patch', '/v1/manager/automations/INACTIVE').send({ enabled: true, delayDays: 30, title: 'Vous nous manquez', body: 'Passez nous voir', channel: 'IN_APP' })).body.code).toBe('GEREE_AILLEURS');
    const a40 = await joinCard('d40@c.test', w.A.slug, 'D40'); const a20 = await joinCard('d20@c.test', w.A.slug, 'D20');
    await prisma.loyaltyCard.updateMany({ where: { id: { in: [a40.card.id, a20.card.id] } }, data: { marketingConsent: true } });
    await purchaseAt(w, a40.card.id, daysAgo(40), 1); await purchaseAt(w, a20.card.id, daysAgo(20), 1);
    await api(w.managerA, 'put', '/v1/manager/inactivity').send({ enabled: true, includeExisting: true, days: 15 }).expect(200);
    expect((await api(w.managerA, 'get', '/v1/manager/inactivity').expect(200)).body.audience.eligible).toBe(2); // 15 j : 40 j et 20 j
    await api(w.managerA, 'put', '/v1/manager/inactivity').send({ days: 45 }).expect(200);
    expect((await api(w.managerA, 'get', '/v1/manager/inactivity').expect(200)).body.audience.eligible).toBe(0); // 45 j : aucun
    await api(w.managerA, 'put', '/v1/manager/inactivity').send({ days: 30 }).expect(200);
    const svc = app.get(InactivityService);
    expect((await svc.run()).sent).toBe(1); expect((await svc.run()).sent).toBe(0); // un seul rappel par cycle
    await purchaseAt(w, a40.card.id, daysAgo(0), 2); // un achat réinitialise le cycle
    expect((await api(w.managerA, 'get', '/v1/manager/inactivity').expect(200)).body.audience.eligible).toBe(0);
    await api(w.managerA, 'put', '/v1/manager/inactivity').send({ days: 3 }).expect(400); // délai personnalisé borné
  });
});
