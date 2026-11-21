import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buy, joinCard, prisma, startApp, stopApp, world } from './helpers';

beforeAll(startApp);
afterAll(stopApp);

/** Scenario documente (docs/TEST_REPORT.md) : 30 sessions pro simultanees, 300 achats repartis sur 30 cartes, API en memoire + PostgreSQL local. */
describe('charge indicative', () => {
  it('P95 de la validation serveur < 2 s sous 30 requêtes simultanées, soldes exacts', async () => {
    const w = await world();
    const cards = [];
    for (let i = 0; i < 30; i++) cards.push((await joinCard(`perf${i}@c.test`, w.A.slug)).card);
    const lat: number[] = [];
    const rounds = 10;
    for (let r = 0; r < rounds; r++) {
      await Promise.all(cards.map(async (c, i) => {
        const t = performance.now();
        const res = await buy(i % 2 ? w.staffA : w.managerA, c.id);
        lat.push(performance.now() - t);
        expect(res.status).toBe(200);
      }));
    }
    lat.sort((a, b) => a - b);
    const p = (q: number) => Math.round(lat[Math.floor(lat.length * q)]);
    console.log(`PERF n=${lat.length} p50=${p(0.5)}ms p95=${p(0.95)}ms max=${Math.round(lat[lat.length - 1])}ms`);
    expect(p(0.95)).toBeLessThan(2000);
    const sum = await prisma.loyaltyCard.aggregate({ _sum: { stampCount: true }, where: { merchantId: w.A.id } });
    expect(await prisma.reward.count({ where: { merchantId: w.A.id } })).toBe(30); // 10 achats chacune = 1 cadeau
    expect(sum._sum.stampCount).toBe(0);
  });
});
