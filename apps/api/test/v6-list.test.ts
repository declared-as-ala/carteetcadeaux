import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, joinCard, login, prisma, startApp, stopApp, world } from './helpers';

beforeAll(startApp);
afterAll(stopApp);

describe('V6 — servir un client depuis la liste', () => {
  const buyFrom = (c: Awaited<ReturnType<typeof login>>, cardId: string, key: string, source: string, expected?: number) => {
    let r = api(c, 'post', `/v1/pro/cards/${cardId}/purchases`, key).set('X-Source', source);
    if (expected !== undefined) r = r.set('X-Expected-Stamps', String(expected));
    return r;
  };
  const K = (n: string) => `list-${n}-${Math.random().toString(36).slice(2, 10)}`;

  it('habilitation explicite, recherche limitée au commerce, homonymes signalés, aucune donnée sensible', async () => {
    const w = await world();
    const a = await joinCard('lina1@c.test', w.A.slug, 'Lina'); const b = await joinCard('lina2@c.test', w.A.slug, 'Lina');
    await joinCard('lina3@c.test', w.B.slug, 'Lina'); // autre commerce : jamais renvoyé
    const search = (c: typeof w.staffA, q: string) => api(c, 'get', `/v1/pro/customers?q=${encodeURIComponent(q)}`);
    expect((await search(w.staffA, 'Lin')).status).toBe(403); // salarié non habilité
    expect((await search(w.staffA, 'Lin')).body.code).toBe('ACCES_LISTE_NON_AUTORISE');
    const res = (await search(w.managerA, 'Lin').expect(200)).body;
    expect(res.results.length).toBe(2); expect(res.ambiguous).toBe(true); expect(res.results.every((r: { sameName: boolean }) => r.sameName)).toBe(true);
    expect(res.results.map((r: { ref: string }) => r.ref).sort()).toEqual([a.card.id.slice(-4).toUpperCase(), b.card.id.slice(-4).toUpperCase()].sort());
    const flat = JSON.stringify(res); expect(flat).not.toContain('@'); expect(flat).not.toContain(a.card.qrToken); expect(flat).not.toContain(a.card.backupCode);
    const byRef = (await search(w.managerA, a.card.id.slice(-5)).expect(200)).body.results;
    expect(byRef.map((r: { cardId: string }) => r.cardId)).toEqual([a.card.id]);
    const team = (await api(w.managerA, 'get', '/v1/manager/team').expect(200)).body.members as { id: string; email: string; canServeFromList: boolean }[];
    const staff = team.find((m) => m.email === 'staff-a@t.test')!; expect(staff.canServeFromList).toBe(false);
    await api(w.managerA, 'patch', `/v1/manager/members/${staff.id}/serve-from-list`).send({ allowed: true }).expect(200);
    expect((await search(w.staffA, 'Lin')).status).toBe(200);
    expect((await search(w.managerB, 'Lin').expect(200)).body.results.length).toBe(1); // le gérant B ne voit que son commerce
  });

  it('ouvrir la fiche ne crédite rien ; confirmation = un tampon ; double clic sans doublon ; solde modifié = reconfirmation ; autre commerce refusé', async () => {
    const w = await world();
    const c = await joinCard('serve@c.test', w.A.slug, 'Lina'); const other = await joinCard('other@c.test', w.B.slug, 'Sam');
    const fiche = (await api(w.managerA, 'get', `/v1/pro/cards/${c.card.id}`).expect(200)).body;
    expect(fiche.stampCount).toBe(0); expect(JSON.stringify(fiche)).not.toContain(c.card.qrToken);
    expect((await prisma.loyaltyCard.findUniqueOrThrow({ where: { id: c.card.id } })).stampCount).toBe(0);
    const k = K('a');
    const r1 = await buyFrom(w.managerA, c.card.id, k, 'list', 0).expect(200);
    const r2 = await buyFrom(w.managerA, c.card.id, k, 'list', 0).expect(200); // double clic / nouvel essai après coupure
    expect(r2.body.replayed).toBe(true); expect(r1.body.stampsAfter).toBe(1);
    expect((await prisma.loyaltyCard.findUniqueOrThrow({ where: { id: c.card.id } })).stampCount).toBe(1);
    const stale = await buyFrom(w.managerA, c.card.id, K('b'), 'list', 0);
    expect(stale.status).toBe(409); expect(stale.body.code).toBe('SOLDE_MODIFIE'); expect(stale.body.current.stampCount).toBe(1);
    expect((await prisma.loyaltyCard.findUniqueOrThrow({ where: { id: c.card.id } })).stampCount).toBe(1);
    await buyFrom(w.managerA, c.card.id, K('c'), 'list', 1).expect(200); // plusieurs achats intentionnels le même jour
    expect((await prisma.loyaltyCard.findUniqueOrThrow({ where: { id: c.card.id } })).stampCount).toBe(2);
    const foreign = await buyFrom(w.managerA, other.card.id, K('d'), 'list', 0);
    expect(foreign.status).toBeGreaterThanOrEqual(400); expect(JSON.stringify(foreign.body)).not.toContain('Sam');
    expect((await buyFrom(w.staffA, c.card.id, K('e'), 'list', 2)).body.code).toBe('ACCES_LISTE_NON_AUTORISE');
    await buyFrom(w.staffA, c.card.id, K('f'), 'camera').expect(200); // le scanner habituel reste ouvert au salarié
    await new Promise((r) => setTimeout(r, 300)); // journalisation asynchrone
    const logs = await prisma.auditLog.findMany({ where: { action: 'purchase.confirmed', targetId: c.card.id } });
    expect(logs.map((l) => (l.metadata as { source: string }).source).sort()).toEqual(['camera', 'list', 'list']);
    expect(logs.every((l) => !!(l.metadata as { operationId: string }).operationId && !!l.actorUserId)).toBe(true);
    expect(await prisma.auditLog.count({ where: { action: 'purchase.refused' } })).toBeGreaterThan(0);
  });

  it('QR et liste en concurrence ; dixième tampon = un seul cadeau, remis une seule fois avec la preuve de la carte', async () => {
    const w = await world();
    const c = await joinCard('ten@c.test', w.A.slug, 'Lina');
    for (let i = 0; i < 7; i++) await buyFrom(w.managerA, c.card.id, K(`s${i}`), 'camera').expect(200);
    const [x, y] = await Promise.all([buyFrom(w.managerA, c.card.id, K('x'), 'camera'), buyFrom(w.managerA, c.card.id, K('y'), 'list', 7)]);
    expect(x.status).toBe(200); expect([200, 409]).toContain(y.status);
    const stamps = (await prisma.loyaltyCard.findUniqueOrThrow({ where: { id: c.card.id } })).stampCount;
    expect(stamps).toBe(y.status === 200 ? 9 : 8);
    if (y.status === 409) await buyFrom(w.managerA, c.card.id, K('z'), 'list', 8).expect(200);
    const ten = await buyFrom(w.managerA, c.card.id, K('ten'), 'list', 9).expect(200);
    expect(ten.body.rewardCreated).toBe(true); expect(await prisma.reward.count({ where: { cardId: c.card.id } })).toBe(1);
    const reward = await prisma.reward.findFirstOrThrow({ where: { cardId: c.card.id } });
    const redeem = (key: string, body: object) => api(w.managerA, 'post', `/v1/pro/rewards/${reward.id}/redeem`, key).set('X-Source', 'list').send(body);
    expect((await redeem(K('r1'), {})).status).toBe(400); // choisir une ligne ne suffit pas
    expect((await redeem(K('r2'), { code: 'ZZZZZZZZZZ' })).body.code).toBe('PREUVE_CARTE_REQUISE');
    const [r3, r4] = await Promise.all([redeem(K('r3'), { code: c.card.backupCode }), redeem(K('r4'), { code: c.card.backupCode })]);
    expect([r3.status, r4.status].sort()).toEqual([200, 409]); // une seule utilisation effective
    expect((await prisma.reward.findUniqueOrThrow({ where: { id: reward.id } })).status).toBe('REDEEMED');
  });
});
