import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AddressInfo } from 'node:net';
import { io as connect, Socket } from 'socket.io-client';
import { api, app, buy, joinCard, key, login, mkMember, mkMerchant, prisma, resetDb, startApp, stopApp, world, World, Client } from './helpers';
import { RealtimeService } from '../src/realtime/realtime.service';

let url = '';
let realtime: RealtimeService;
beforeAll(async () => {
  await startApp();
  await app.listen(0, '127.0.0.1');
  url = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  realtime = app.get(RealtimeService);
});
afterAll(stopApp);

const sockets: Socket[] = [];
afterAll(() => sockets.forEach((s) => s.close()));

/** Ouvre un socket authentifie par le cookie de session ; resout apres « ready » ou rejette avec le message d'erreur. */
function open(c: Client | null, extraHeaders: Record<string, string> = {}): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const s = connect(url, { path: '/socket.io', transports: ['websocket'], reconnection: false, extraHeaders: { ...(c ? { Cookie: c.cookie } : {}), ...extraHeaders } });
    sockets.push(s);
    s.on('ready', () => resolve(s));
    s.on('connect_error', (e) => reject(new Error(e.message)));
    setTimeout(() => reject(new Error('timeout')), 5000);
  });
}
function collect(s: Socket, ...events: string[]) {
  const got: { event: string; data: any }[] = [];
  for (const e of events) s.on(e, (data) => got.push({ event: e, data }));
  return got;
}
const until = async (cond: () => boolean, ms = 4000) => { const t = Date.now(); while (!cond()) { if (Date.now() - t > ms) throw new Error('condition non atteinte'); await new Promise((r) => setTimeout(r, 25)); } };
const quiet = (ms = 600) => new Promise((r) => setTimeout(r, ms));

describe('Temps réel Socket.IO', () => {
  let w: World;
  beforeEach(async () => { w = await world(); sockets.splice(0).forEach((s) => s.close()); });

  it('authentification : sans cookie, cookie invalide ou origine étrangère = connexion refusée', async () => {
    await expect(open(null)).rejects.toThrow('NON_AUTHENTIFIE');
    await expect(open({ cookie: 'av_session=faux', csrf: '', kind: '' })).rejects.toThrow('NON_AUTHENTIFIE');
    await expect(open(w.staffA, { Origin: 'https://evil.example' })).rejects.toThrow('ORIGINE_REFUSEE');
  });

  it('achat validé : le client, l’équipe et le gérant du commerce reçoivent l’événement après commit ; tampons exacts', async () => {
    const { client, card } = await joinCard('live@c.test', w.A.slug, 'Léa');
    const cs = await open(client); const ss = await open(w.staffA); const ms = await open(w.managerA);
    const onClient = collect(cs, 'card.updated'); const onStaff = collect(ss, 'ops.created'); const onMgr = collect(ms, 'ops.created');
    await buy(w.staffA, card.id).expect(200);
    await until(() => onClient.length === 1 && onStaff.length === 1 && onMgr.length === 1);
    expect(onClient[0].data).toMatchObject({ cardId: card.id, kind: 'PURCHASE', stampCount: 1, threshold: 10, rewardsAvailable: 0, rewardCreated: false, opSeq: 1 });
    expect(onStaff[0].data).toMatchObject({ cardId: card.id, kind: 'PURCHASE', clientLabel: 'Léa', stampsAfter: 1 });
    expect(JSON.stringify([onClient, onStaff])).not.toMatch(/@|qrToken|backupCode|password/i); // aucune donnée sensible
    expect(onClient[0].data.eventId).toMatch(/^\d+$/);
  });

  it('10e achat : cadeau créé et compteur remis à 0 annoncés en direct ; puis utilisation du cadeau', async () => {
    const { client, card } = await joinCard('ten@c.test', w.A.slug);
    const cs = await open(client); const got = collect(cs, 'card.updated');
    for (let i = 0; i < 10; i++) await buy(w.staffA, card.id).expect(200);
    await until(() => got.length === 10);
    const last = got[9].data;
    expect(last).toMatchObject({ kind: 'PURCHASE', stampCount: 0, rewardsAvailable: 1, rewardCreated: true, opSeq: 10 });
    const reward = await prisma.reward.findFirstOrThrow({ where: { cardId: card.id } });
    await api(w.staffA, 'post', `/v1/pro/rewards/${reward.id}/redeem`, key()).expect(200);
    await until(() => got.length === 11);
    expect(got[10].data).toMatchObject({ kind: 'REDEMPTION', rewardsAvailable: 0, stampCount: 0 });
    // versions croissantes : le client ignore tout événement dont opSeq <= celui déjà affiché
    const seqs = got.map((g) => g.data.opSeq); expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
  });

  it('isolation : un autre client, l’équipe d’un autre commerce et un client non concerné ne reçoivent RIEN', async () => {
    const { card } = await joinCard('mine@c.test', w.A.slug);
    const other = await joinCard('other@c.test', w.A.slug);
    const sOther = await open(other.client); const sStaffB = await open(w.staffB); const sMgrB = await open(w.managerB);
    const gOther = collect(sOther, 'card.updated', 'ops.created'); const gB = collect(sStaffB, 'card.updated', 'ops.created', 'merchant.status_changed'); const gMB = collect(sMgrB, 'card.updated', 'ops.created');
    await buy(w.staffA, card.id).expect(200);
    await quiet();
    expect(gOther).toHaveLength(0); expect(gB).toHaveLength(0); expect(gMB).toHaveLength(0);
  });

  it('le client ne peut s’abonner à aucune autre salle (aucun gestionnaire d’abonnement côté serveur)', async () => {
    const { card } = await joinCard('mine2@c.test', w.A.slug);
    const spy = await joinCard('spy@c.test', w.A.slug);
    const ss = await open(spy.client); const got = collect(ss, 'card.updated');
    for (const room of [`user:${spy.card.userId}`, 'admin', `merchant:${w.A.id}`]) ss.emit('join', room), ss.emit('subscribe', room), ss.emit('card.watch', card.id);
    await buy(w.staffA, card.id).expect(200);
    await quiet();
    expect(got).toHaveLength(0);
  });

  it('rejeu idempotent (même clé) : un seul achat, un seul événement', async () => {
    const { client, card } = await joinCard('idem@c.test', w.A.slug);
    const cs = await open(client); const got = collect(cs, 'card.updated');
    const k = key();
    const rs = await Promise.all([buy(w.staffA, card.id, k), buy(w.staffA, card.id, k), buy(w.staffA, card.id, k)]);
    expect(rs.every((r) => r.status === 200)).toBe(true);
    await until(() => got.length >= 1); await quiet();
    expect(got).toHaveLength(1);
    expect(await prisma.loyaltyOperation.count({ where: { cardId: card.id } })).toBe(1);
  });

  it('transaction refusée ou annulée (commerce suspendu) : aucun événement', async () => {
    const { client, card } = await joinCard('rb@c.test', w.A.slug);
    const cs = await open(client); const ss = await open(w.staffA);
    const g1 = collect(cs, 'card.updated'); const g2 = collect(ss, 'ops.created');
    await prisma.merchant.update({ where: { id: w.A.id }, data: { status: 'SUSPENDED' } });
    expect((await buy(w.staffA, card.id)).status).toBe(403);
    await quiet();
    expect(g1).toHaveLength(0); expect(g2).toHaveLength(0);
    expect(await prisma.realtimeOutbox.count()).toBe(0); // rien n'a été écrit dans l'outbox
  });

  it('achats simultanés sur la même carte : N événements, N tampons, ordre cohérent (opSeq)', async () => {
    const { client, card } = await joinCard('conc@c.test', w.A.slug);
    const cs = await open(client); const got = collect(cs, 'card.updated');
    const rs = await Promise.all(Array.from({ length: 6 }, () => buy(w.staffA, card.id)));
    expect(rs.every((r) => r.status === 200)).toBe(true);
    await until(() => got.length === 6);
    expect(got.map((g) => g.data.opSeq).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6]);
    expect((await prisma.loyaltyCard.findUniqueOrThrow({ where: { id: card.id } })).stampCount).toBe(6);
  });

  it('publication différée : un événement en attente (service indisponible puis rétabli) est livré par le balayage', async () => {
    const { client, card } = await joinCard('late@c.test', w.A.slug);
    const cs = await open(client); const got = collect(cs, 'card.updated');
    await prisma.realtimeOutbox.create({ data: { room: `user:${card.userId}`, event: 'card.updated', payload: { cardId: card.id, kind: 'PURCHASE', stampCount: 3, opSeq: 99 } } });
    await realtime.flush(); // équivaut au balayage périodique
    await until(() => got.length === 1);
    expect(got[0].data.opSeq).toBe(99);
    expect(await prisma.realtimeOutbox.count({ where: { publishedAt: null } })).toBe(0);
  });

  it('reconnexion : après coupure, le client se reconnecte, resynchronise par REST et n’obtient pas de doublon', async () => {
    const { client, card } = await joinCard('rec@c.test', w.A.slug);
    const first = await open(client);
    await buy(w.staffA, card.id).expect(200);
    first.close();
    await buy(w.staffA, card.id).expect(200); // événement manqué pendant la coupure
    await quiet(300);
    const again = await open(client); const got = collect(again, 'card.updated');
    // Source de vérité : REST. L'état courant est exact sans rejouer d'événements.
    const detail = await api(client, 'get', `/v1/me/cards/${card.id}`).expect(200);
    expect(detail.body.stampCount).toBe(2);
    await buy(w.staffA, card.id).expect(200);
    await until(() => got.length === 1);
    expect(got[0].data).toMatchObject({ stampCount: 3, opSeq: 3 });
  });

  it('salarié révoqué : socket coupé aussitôt et plus aucun événement', async () => {
    const { card } = await joinCard('rv@c.test', w.A.slug);
    const ss = await open(w.staffA); const got = collect(ss, 'ops.created');
    const team = await api(w.managerA, 'get', '/v1/manager/team').expect(200);
    const m = team.body.members.find((x: { email: string }) => x.email === 'staff-a@t.test');
    await api(w.managerA, 'delete', `/v1/manager/members/${m.id}`).expect(204);
    await until(() => ss.disconnected);
    await buy(w.managerA, card.id).expect(200);
    await quiet();
    expect(got).toHaveLength(0);
    await expect(open(w.staffA)).rejects.toThrow(); // session fermée : reconnexion impossible
  });

  it('session fermée (déconnexion) : le socket est coupé à la prochaine revalidation', async () => {
    const { client } = await joinCard('lo@c.test', w.A.slug);
    const cs = await open(client);
    await api(client, 'post', '/v1/auth/logout').expect(204);
    await realtime.revalidate();
    await until(() => cs.disconnected);
  });

  it('Super Admin : reçoit création / changement d’état des commerces ; ni le gérant ni le client ne les reçoivent', async () => {
    await prisma.user.create({ data: { email: 'root@av.test', normalizedEmail: 'root@av.test', emailVerifiedAt: new Date(), isPlatformAdmin: true } });
    const admin = await login('root@av.test', 'admin');
    const sa = await open(admin); const sm = await open(w.managerA); const { client } = await joinCard('x@c.test', w.A.slug); const sc = await open(client);
    const gAdmin = collect(sa, 'merchant.created', 'merchant.status_changed'); const gMgr = collect(sm, 'merchant.created', 'merchant.status_changed'); const gCli = collect(sc, 'merchant.created', 'merchant.status_changed');
    const created = await api(admin, 'post', '/v1/admin/merchants').send({ slug: 'live-shop', name: 'Live Shop', offerText: 'Dix = un', termsText: 'Conditions de test', rewardLabel: 'Un cadeau', eligibilityText: 'Achat payé' }).expect(201);
    await api(admin, 'post', `/v1/admin/merchants/${created.body.id}/status`).send({ status: 'ACTIVE' }).expect(200);
    await until(() => gAdmin.length === 2);
    expect(gAdmin.map((g) => g.event)).toEqual(['merchant.created', 'merchant.status_changed']);
    // le gérant du commerce A ne reçoit pas les évènements d'un autre commerce
    await quiet();
    expect(gMgr).toHaveLength(0); expect(gCli).toHaveLength(0);
    // changement d'état de SON commerce : reçu par l'équipe de ce commerce uniquement
    await api(admin, 'post', `/v1/admin/merchants/${w.A.id}/status`).send({ status: 'SUSPENDED' }).expect(200);
    await until(() => gMgr.length === 1);
    expect(gMgr[0].data).toMatchObject({ merchantId: w.A.id, to: 'SUSPENDED' });
    expect(gCli).toHaveLength(0);
  });
});
