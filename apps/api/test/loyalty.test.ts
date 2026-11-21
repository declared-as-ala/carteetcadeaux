import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { api, buy, joinCard, key, prisma, startApp, stopApp, world, World } from './helpers';

let w: World;
beforeAll(startApp);
afterAll(stopApp);
beforeEach(async () => { w = await world(); });

const cardState = async (id: string) => {
  const c = await prisma.loyaltyCard.findUniqueOrThrow({ where: { id } });
  const avail = await prisma.reward.count({ where: { cardId: id, status: 'AVAILABLE' } });
  return { stamps: c.stampCount, avail };
};

describe('T01/T02 inscription', () => {
  it('T01 : nouvelle inscription = carte à zéro tampon, aucun cadeau', async () => {
    const { card } = await joinCard('new@c.test', w.A.slug);
    expect(await cardState(card.id)).toEqual({ stamps: 0, avail: 0 });
    expect(await prisma.loyaltyOperation.count({ where: { cardId: card.id } })).toBe(0);
  });
  it('T02 : même client = même carte, aucun doublon, solde conservé', async () => {
    const { client, card } = await joinCard('same@c.test', w.A.slug);
    await buy(w.staffA, card.id).expect(200);
    const again = await api(client, 'post', '/v1/me/cards/join').send({ slug: w.A.slug }).expect(200);
    expect(again.body).toEqual({ cardId: card.id, created: false });
    expect(await prisma.loyaltyCard.count({ where: { userId: card.userId, merchantId: w.A.id } })).toBe(1);
    expect(await cardState(card.id)).toEqual({ stamps: 1, avail: 0 });
  });
  it('rejoindre deux commerces = deux cartes indépendantes pour un seul compte', async () => {
    const a = await joinCard('multi@c.test', w.A.slug);
    const b = await api(a.client, 'post', '/v1/me/cards/join').send({ slug: w.B.slug }).expect(200);
    expect(b.body.cardId).not.toBe(a.card.id);
    await buy(w.staffA, a.card.id).expect(200);
    expect(await cardState(b.body.cardId)).toEqual({ stamps: 0, avail: 0 });
    expect(await prisma.user.count({ where: { normalizedEmail: 'multi@c.test' } })).toBe(1);
  });
  it('inscription impossible si le commerce n’est pas ACTIF', async () => {
    await prisma.merchant.update({ where: { id: w.A.id }, data: { status: 'PREPARATION' } });
    const c = await (await import('./helpers')).login('prep@c.test', 'client');
    const r = await api(c, 'post', '/v1/me/cards/join').send({ slug: w.A.slug });
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('INSCRIPTIONS_FERMEES');
  });
});

describe('T03/T04/T05 progression', () => {
  it('T03 : 1 à 9 achats = progression exacte, auteur et historique', async () => {
    const { card } = await joinCard('p@c.test', w.A.slug);
    for (let i = 1; i <= 9; i++) {
      const r = await buy(w.staffA, card.id).expect(200);
      expect(r.body.stampsBefore).toBe(i - 1);
      expect(r.body.stampsAfter).toBe(i);
      expect(r.body.rewardCreated).toBe(false);
    }
    const ops = await prisma.loyaltyOperation.findMany({ where: { cardId: card.id }, orderBy: { seq: 'asc' } });
    expect(ops).toHaveLength(9);
    expect(ops.every((o) => o.actorUserId === w.staffAUserId && o.type === 'PURCHASE')).toBe(true);
    expect(ops.map((o) => o.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });
  it('T04 : dixième achat = compteur 0 ET un cadeau créé ensemble', async () => {
    const { card } = await joinCard('p10@c.test', w.A.slug);
    for (let i = 0; i < 9; i++) await buy(w.staffA, card.id).expect(200);
    const r = await buy(w.staffA, card.id).expect(200);
    expect(r.body).toMatchObject({ stampsBefore: 9, stampsAfter: 0, rewardCreated: true, rewardsAvailable: 1 });
    expect(await cardState(card.id)).toEqual({ stamps: 0, avail: 1 });
    const rw = await prisma.reward.findFirstOrThrow({ where: { cardId: card.id } });
    expect(rw.sourceOperationId).toBe(r.body.operationId);
  });
  it('T05 : 24 achats = 4 tampons + 2 cadeaux non utilisés ; utiliser un cadeau garde 4 tampons', async () => {
    const { card } = await joinCard('p24@c.test', w.A.slug);
    for (let i = 0; i < 24; i++) await buy(w.staffA, card.id).expect(200);
    expect(await cardState(card.id)).toEqual({ stamps: 4, avail: 2 });
    const rw = await prisma.reward.findFirstOrThrow({ where: { cardId: card.id, status: 'AVAILABLE' } });
    await api(w.staffA, 'post', `/v1/pro/rewards/${rw.id}/redeem`, key()).expect(200);
    expect(await cardState(card.id)).toEqual({ stamps: 4, avail: 1 });
  });
  it('réinscription/scan répété ne remet jamais le solde à zéro', async () => {
    const { client, card } = await joinCard('keep@c.test', w.A.slug);
    for (let i = 0; i < 3; i++) await buy(w.staffA, card.id).expect(200);
    await api(client, 'post', '/v1/me/cards/join').send({ slug: w.A.slug }).expect(200);
    await api(w.staffA, 'post', '/v1/pro/cards/resolve').send({ qr: card.qrToken }).expect(200);
    expect(await cardState(card.id)).toEqual({ stamps: 3, avail: 0 });
  });
});

describe('scan : aucune écriture, résolution contrôlée', () => {
  it('un scan (QR ou code de secours) ne crédite rien et expose un repère limité sans e-mail', async () => {
    const { card } = await joinCard('scan@c.test', w.A.slug, 'Camille');
    const byQr = await api(w.staffA, 'post', '/v1/pro/cards/resolve').send({ qr: card.qrToken }).expect(200);
    const byCode = await api(w.staffA, 'post', '/v1/pro/cards/resolve').send({ code: card.backupCode.toLowerCase() }).expect(200);
    expect(byQr.body.cardId).toBe(card.id);
    expect(byCode.body.cardId).toBe(card.id);
    expect(byQr.body.clientLabel).toBe('Camille');
    expect(JSON.stringify(byQr.body)).not.toContain('scan@c.test');
    expect(await prisma.loyaltyOperation.count()).toBe(0);
  });
  it('le QR personnel ne contient ni e-mail ni solde (jeton opaque à forte entropie)', async () => {
    const { card } = await joinCard('opaque@c.test', w.A.slug);
    expect(card.qrToken).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(card.qrToken).not.toContain('opaque');
    expect(card.backupCode).toMatch(/^[2-9A-HJKMNP-Z]{10}$/);
  });
});

describe('T07 idempotence', () => {
  it('T07 : même clé rejouée (réessai réseau) = un seul achat, même résultat', async () => {
    const { card } = await joinCard('idem@c.test', w.A.slug);
    const k = key();
    const r1 = await buy(w.staffA, card.id, k).expect(200);
    const r2 = await buy(w.staffA, card.id, k).expect(200);
    expect(r2.body.operationId).toBe(r1.body.operationId);
    expect(r2.body.replayed).toBe(true);
    expect(await cardState(card.id)).toEqual({ stamps: 1, avail: 0 });
  });
  it('T07 : double clic concurrent (6 requêtes, même clé) = +1 exactement', async () => {
    const { card } = await joinCard('dbl@c.test', w.A.slug);
    const k = key();
    const rs = await Promise.all(Array.from({ length: 6 }, () => buy(w.staffA, card.id, k)));
    expect(rs.every((r) => r.status === 200)).toBe(true);
    expect(new Set(rs.map((r) => r.body.operationId)).size).toBe(1);
    expect(await cardState(card.id)).toEqual({ stamps: 1, avail: 0 });
    expect(await prisma.loyaltyOperation.count({ where: { cardId: card.id } })).toBe(1);
  });
  it('même clé avec un contenu différent (autre carte) = conflit 409, aucune écriture', async () => {
    const a = await joinCard('c1@c.test', w.A.slug); const b = await joinCard('c2@c.test', w.A.slug);
    const k = key();
    await buy(w.staffA, a.card.id, k).expect(200);
    const r = await buy(w.staffA, b.card.id, k);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('CLE_IDEMPOTENCE_CONFLIT');
    expect(await cardState(b.card.id)).toEqual({ stamps: 0, avail: 0 });
  });
  it('même clé, deux cartes, requêtes simultanées : une seule écriture, l’autre en conflit', async () => {
    const a = await joinCard('d1@c.test', w.A.slug); const b = await joinCard('d2@c.test', w.A.slug);
    const k = key();
    const [r1, r2] = await Promise.all([buy(w.staffA, a.card.id, k), buy(w.staffA, b.card.id, k)]);
    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
    expect(await prisma.loyaltyOperation.count()).toBe(1);
  });
  it('clé d’idempotence absente ou invalide = 400', async () => {
    const { card } = await joinCard('nokey@c.test', w.A.slug);
    const r = await api(w.staffA, 'post', `/v1/pro/cards/${card.id}/purchases`);
    expect(r.status).toBe(400);
    expect((await buy(w.staffA, card.id, 'court')).status).toBe(400);
  });
  it('statut d’une action par clé : confirmé après succès, inconnu sinon (vérifier avant de réessayer)', async () => {
    const { card } = await joinCard('stat@c.test', w.A.slug);
    const k = key();
    expect((await api(w.staffA, 'get', `/v1/pro/actions/${k}`)).body.status).toBe('UNKNOWN');
    await buy(w.staffA, card.id, k).expect(200);
    const s = await api(w.staffA, 'get', `/v1/pro/actions/${k}`).expect(200);
    expect(s.body.status).toBe('CONFIRMED');
    expect(s.body.result.stampsAfter).toBe(1);
    // L'autre commerce ne voit pas cette cle.
    expect((await api(w.staffB, 'get', `/v1/pro/actions/${k}`)).body.status).toBe('UNKNOWN');
  });
});

describe('T08 concurrence', () => {
  it('T08 : deux achats distincts simultanés = +2 exactement', async () => {
    const { card } = await joinCard('conc2@c.test', w.A.slug);
    const rs = await Promise.all([buy(w.staffA, card.id), buy(w.staffA, card.id)]);
    expect(rs.every((r) => r.status === 200)).toBe(true);
    expect(await cardState(card.id)).toEqual({ stamps: 2, avail: 0 });
  });
  it('25 achats distincts simultanés (deux salariés) = 5 tampons + 2 cadeaux, journal cohérent', async () => {
    const { card } = await joinCard('conc25@c.test', w.A.slug);
    const rs = await Promise.all(Array.from({ length: 25 }, (_, i) => buy(i % 2 ? w.staffA : w.managerA, card.id)));
    expect(rs.every((r) => r.status === 200)).toBe(true);
    expect(await cardState(card.id)).toEqual({ stamps: 5, avail: 2 });
    const ops = await prisma.loyaltyOperation.findMany({ where: { cardId: card.id }, orderBy: { seq: 'asc' } });
    expect(ops.map((o) => o.seq)).toEqual(Array.from({ length: 25 }, (_, i) => i + 1));
    // Chaque operation enchaine exactement sur la precedente (aucune mise a jour perdue).
    for (let i = 1; i < ops.length; i++) expect(ops[i].stampsBefore).toBe(ops[i - 1].stampsAfter);
  });
});

describe('T06 cadeau à usage unique', () => {
  async function cardWithReward() {
    const { card } = await joinCard(`rw${Math.random()}@c.test`, w.A.slug);
    for (let i = 0; i < 10; i++) await buy(w.staffA, card.id).expect(200);
    const rw = await prisma.reward.findFirstOrThrow({ where: { cardId: card.id } });
    return { card, rw };
  }
  it('T06 : deux confirmations concurrentes (clés différentes) = un seul usage', async () => {
    const { card, rw } = await cardWithReward();
    const rs = await Promise.all([
      api(w.staffA, 'post', `/v1/pro/rewards/${rw.id}/redeem`, key()), api(w.managerA, 'post', `/v1/pro/rewards/${rw.id}/redeem`, key()),
      api(w.staffA, 'post', `/v1/pro/rewards/${rw.id}/redeem`, key()),
    ]);
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect(rs.find((r) => r.status === 409)!.body.code).toBe('CADEAU_DEJA_UTILISE');
    expect(await prisma.loyaltyOperation.count({ where: { cardId: card.id, type: 'REWARD_REDEMPTION' } })).toBe(1);
    expect(await cardState(card.id)).toEqual({ stamps: 0, avail: 0 });
  });
  it('rejeu de la même clé = même résultat, un seul usage', async () => {
    const { rw } = await cardWithReward();
    const k = key();
    const a = await api(w.staffA, 'post', `/v1/pro/rewards/${rw.id}/redeem`, k).expect(200);
    const b = await api(w.staffA, 'post', `/v1/pro/rewards/${rw.id}/redeem`, k).expect(200);
    expect(b.body.operationId).toBe(a.body.operationId);
  });
  it('l’échange n’ajoute aucun tampon et conserve ceux de la série en cours', async () => {
    const { card, rw } = await cardWithReward();
    await buy(w.staffA, card.id).expect(200);
    const r = await api(w.staffA, 'post', `/v1/pro/rewards/${rw.id}/redeem`, key()).expect(200);
    expect(r.body).toMatchObject({ stampsBefore: 1, stampsAfter: 1, rewardsAvailable: 0 });
    expect(await cardState(card.id)).toEqual({ stamps: 1, avail: 0 });
  });
  it('cadeau d’un autre commerce = introuvable, jamais consommé', async () => {
    const { rw } = await cardWithReward();
    const r = await api(w.staffB, 'post', `/v1/pro/rewards/${rw.id}/redeem`, key());
    expect(r.status).toBe(404);
    expect((await prisma.reward.findUniqueOrThrow({ where: { id: rw.id } })).status).toBe('AVAILABLE');
  });
});

describe('T14 corrections et suspension', () => {
  it('annule le dernier achat : motif obligatoire, compensation, opération initiale conservée', async () => {
    const { card } = await joinCard('rev@c.test', w.A.slug);
    const last = await (async () => { let r; for (let i = 0; i < 3; i++) r = await buy(w.staffA, card.id).expect(200); return r!; })();
    const op = last.body.operationId;
    const noReason = await api(w.managerA, 'post', `/v1/manager/operations/${op}/reverse`, key()).send({ reason: '' });
    expect(noReason.status).toBe(400);
    const r = await api(w.managerA, 'post', `/v1/manager/operations/${op}/reverse`, key()).send({ reason: 'Erreur de saisie' }).expect(200);
    expect(r.body).toMatchObject({ type: 'PURCHASE_REVERSAL', stampsBefore: 3, stampsAfter: 2 });
    expect(await cardState(card.id)).toEqual({ stamps: 2, avail: 0 });
    expect(await prisma.loyaltyOperation.count({ where: { cardId: card.id } })).toBe(4); // journal non efface
    expect(await prisma.auditLog.count({ where: { action: 'operation.reversed' } })).toBe(1);
  });
  it('un salarié (non gérant) ne peut pas corriger', async () => {
    const { card } = await joinCard('rev2@c.test', w.A.slug);
    const b = await buy(w.staffA, card.id).expect(200);
    const r = await api(w.staffA, 'post', `/v1/manager/operations/${b.body.operationId}/reverse`, key()).send({ reason: 'test' });
    expect(r.status).toBe(403);
  });
  it('refusée si une opération ultérieure existe (support documenté)', async () => {
    const { card } = await joinCard('rev3@c.test', w.A.slug);
    const first = await buy(w.staffA, card.id).expect(200);
    await buy(w.staffA, card.id).expect(200);
    const r = await api(w.managerA, 'post', `/v1/manager/operations/${first.body.operationId}/reverse`, key()).send({ reason: 'ancien achat' });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('CORRECTION_NON_DERNIERE');
    expect(await cardState(card.id)).toEqual({ stamps: 2, avail: 0 });
  });
  it('annuler le 10e achat : cadeau disponible retiré, retour à 9 tampons', async () => {
    const { card } = await joinCard('rev4@c.test', w.A.slug);
    let last;
    for (let i = 0; i < 10; i++) last = await buy(w.staffA, card.id).expect(200);
    expect(await cardState(card.id)).toEqual({ stamps: 0, avail: 1 });
    await api(w.managerA, 'post', `/v1/manager/operations/${last!.body.operationId}/reverse`, key()).send({ reason: 'Doublon constaté' }).expect(200);
    expect(await cardState(card.id)).toEqual({ stamps: 9, avail: 0 });
    expect((await prisma.reward.findFirstOrThrow({ where: { cardId: card.id } })).status).toBe('CANCELLED');
  });
  it('cadeau du seuil déjà utilisé : correction ordinaire interdite, rien ne change', async () => {
    const { card } = await joinCard('rev5@c.test', w.A.slug);
    let tenth;
    for (let i = 0; i < 10; i++) tenth = await buy(w.staffA, card.id).expect(200);
    const rw = await prisma.reward.findFirstOrThrow({ where: { cardId: card.id } });
    await api(w.staffA, 'post', `/v1/pro/rewards/${rw.id}/redeem`, key()).expect(200);
    const r = await api(w.managerA, 'post', `/v1/manager/operations/${tenth!.body.operationId}/reverse`, key()).send({ reason: 'test' });
    expect(r.status).toBe(409); // une operation (l'usage) est posterieure
    expect(await cardState(card.id)).toEqual({ stamps: 0, avail: 0 });
  });
  it('la même correction rejouée (même clé) ne s’applique qu’une fois ; une seconde annulation distincte est refusée', async () => {
    const { card } = await joinCard('rev6@c.test', w.A.slug);
    const b = await buy(w.staffA, card.id).expect(200);
    const k = key();
    await api(w.managerA, 'post', `/v1/manager/operations/${b.body.operationId}/reverse`, k).send({ reason: 'erreur' }).expect(200);
    const again = await api(w.managerA, 'post', `/v1/manager/operations/${b.body.operationId}/reverse`, k).send({ reason: 'erreur' }).expect(200);
    expect(again.body.replayed).toBe(true);
    const other = await api(w.managerA, 'post', `/v1/manager/operations/${b.body.operationId}/reverse`, key()).send({ reason: 'encore' });
    expect(other.status).toBe(409);
    expect(await cardState(card.id)).toEqual({ stamps: 0, avail: 0 });
  });
  it('commerce SUSPENDU : consultation possible, écritures bloquées, soldes intacts', async () => {
    const { card } = await joinCard('susp@c.test', w.A.slug);
    for (let i = 0; i < 10; i++) await buy(w.staffA, card.id).expect(200);
    await buy(w.staffA, card.id).expect(200);
    const rw = await prisma.reward.findFirstOrThrow({ where: { cardId: card.id } });
    const last = await prisma.loyaltyOperation.findFirstOrThrow({ where: { cardId: card.id }, orderBy: { seq: 'desc' } });
    await prisma.merchant.update({ where: { id: w.A.id }, data: { status: 'SUSPENDED' } });
    expect((await buy(w.staffA, card.id)).status).toBe(403);
    expect((await buy(w.staffA, card.id)).body.code).toBe('COMMERCE_NON_ACTIF');
    expect((await api(w.staffA, 'post', `/v1/pro/rewards/${rw.id}/redeem`, key())).status).toBe(403);
    expect((await api(w.managerA, 'post', `/v1/manager/operations/${last.id}/reverse`, key()).send({ reason: 'test' })).status).toBe(403);
    await api(w.staffA, 'post', '/v1/pro/cards/resolve').send({ qr: card.qrToken }).expect(200); // consultation OK
    expect(await cardState(card.id)).toEqual({ stamps: 1, avail: 1 });
    // Les nouvelles inscriptions sont fermees aussi.
    const c = await (await import('./helpers')).login('late@c.test', 'client');
    expect((await api(c, 'post', '/v1/me/cards/join').send({ slug: w.A.slug })).status).toBe(403);
  });
});

describe('intégrité en base (défense en profondeur)', () => {
  it('le journal est immuable : UPDATE et DELETE refusés par le SGBD', async () => {
    const { card } = await joinCard('imm@c.test', w.A.slug);
    const b = await buy(w.staffA, card.id).expect(200);
    await expect(prisma.loyaltyOperation.update({ where: { id: b.body.operationId }, data: { stampsAfter: 99 } })).rejects.toThrow();
    await expect(prisma.loyaltyOperation.delete({ where: { id: b.body.operationId } })).rejects.toThrow();
  });
  it('un solde négatif est impossible (CHECK)', async () => {
    const { card } = await joinCard('neg@c.test', w.A.slug);
    await expect(prisma.loyaltyCard.update({ where: { id: card.id }, data: { stampCount: -1 } })).rejects.toThrow();
  });
  it('un cadeau consommé ne peut pas revenir à AVAILABLE', async () => {
    const { card } = await joinCard('rwfinal@c.test', w.A.slug);
    for (let i = 0; i < 10; i++) await buy(w.staffA, card.id).expect(200);
    const rw = await prisma.reward.findFirstOrThrow({ where: { cardId: card.id } });
    await api(w.staffA, 'post', `/v1/pro/rewards/${rw.id}/redeem`, key()).expect(200);
    await expect(prisma.reward.update({ where: { id: rw.id }, data: { status: 'AVAILABLE' } })).rejects.toThrow();
    await expect(prisma.reward.delete({ where: { id: rw.id } })).rejects.toThrow();
  });
  it('une carte ne peut pas être rattachée à un programme d’un autre commerce (FK composite)', async () => {
    const progB = await prisma.loyaltyProgram.findFirstOrThrow({ where: { merchantId: w.B.id } });
    const u = await prisma.user.create({ data: { email: 'x@c.test', normalizedEmail: 'x@c.test' } });
    await expect(prisma.loyaltyCard.create({ data: { userId: u.id, merchantId: w.A.id, programId: progB.id, qrToken: 'tok-xxxxxxxxxxxxxxxxxxxxxxxx1', backupCode: 'AAAAAAAAAA' } })).rejects.toThrow();
  });
  it('le seuil d’un programme actif ne se modifie pas par simple UPDATE', async () => {
    await expect(prisma.loyaltyProgram.update({ where: { merchantId: w.A.id }, data: { threshold: 5 } })).rejects.toThrow();
  });
});
