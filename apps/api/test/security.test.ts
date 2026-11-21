import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { sha256 } from '../src/common/crypto';
import { api, app, buy, clearRateState, joinCard, key, login, loginAdmin, mail, mkMember, mkMerchant, prisma, resetDb, startApp, stopApp, TEST_PASSWORD, world, World } from './helpers';

beforeAll(startApp);
afterAll(stopApp);

const http = () => request(app.getHttpServer());
const bin = (res: any, cb: any) => { const d: Buffer[] = []; res.on("data", (x: Buffer) => d.push(x)); res.on("end", () => cb(null, Buffer.concat(d))); };
const rawLogin = (email: string, password: string, space: 'client' | 'pro' | 'admin' = 'client') => http().post('/v1/auth/login').send({ email, password, space });
const linkToken = (email: string) => /token=([A-Za-z0-9_-]+)/.exec(mail.lastTo(email.toLowerCase())!.text)![1];
const GOOD = 'Un-Bon-Mot-De-Passe-9';

describe('Authentification e-mail + mot de passe (Argon2id)', () => {
  beforeEach(async () => { await resetDb(); });

  it('inscription client : compte créé, cookie HttpOnly, mot de passe haché Argon2id (jamais en clair)', async () => {
    const r = await http().post('/v1/auth/register').send({ email: 'neo@c.test', password: GOOD, firstName: 'Neo' }).expect(201);
    expect(r.body.kind).toBe('CLIENT');
    const ck = (r.headers['set-cookie'] as unknown as string[])[0];
    expect(ck).toMatch(/HttpOnly/i);
    const u = await prisma.user.findUniqueOrThrow({ where: { normalizedEmail: 'neo@c.test' } });
    expect(u.passwordHash).toMatch(/^\$argon2id\$/);
    expect(u.passwordHash).not.toContain(GOOD);
    const me = await api({ cookie: ck.split(';')[0], csrf: r.body.csrfToken, kind: 'CLIENT' }, 'get', '/v1/me').expect(200);
    expect(JSON.stringify(me.body)).not.toMatch(/argon2|passwordHash/);
    expect((await http().post('/v1/auth/register').send({ email: 'neo@c.test', password: GOOD })).status).toBe(409);
  });
  it('politique : trop court, trop courant, répétitif, contenant l’e-mail = refusés', async () => {
    for (const password of ['court1', 'motdepasse123', 'aaaaaaaaaaaa', 'wesley-secret-1']) {
      const r = await http().post('/v1/auth/register').send({ email: 'wesley@c.test', password });
      expect(r.status, password).toBe(400);
    }
  });
  it('connexion : bon mot de passe ouvre la session ; mauvais mot de passe et compte inconnu = même réponse', async () => {
    await login('known@c.test', 'client');
    const ok = await rawLogin('known@c.test', TEST_PASSWORD).expect(200);
    expect(ok.body.csrfToken).toBeTruthy();
    const bad = await rawLogin('known@c.test', 'Mauvais-mot-de-passe-1');
    const unknown = await rawLogin('ghost@c.test', 'Mauvais-mot-de-passe-1');
    expect(bad.status).toBe(401); expect(unknown.status).toBe(401);
    expect(bad.body).toEqual(unknown.body);
    expect(bad.headers['set-cookie']).toBeUndefined();
  });
  it('verrouillage : 5 échecs = compte verrouillé, même le bon mot de passe est refusé ; déverrouillage après le délai', async () => {
    await login('lock@c.test', 'client');
    for (let i = 0; i < 5; i++) expect((await rawLogin('lock@c.test', 'Faux-mot-de-passe-1')).status).toBe(401);
    expect((await rawLogin('lock@c.test', TEST_PASSWORD)).status).toBe(401);
    const u = await prisma.user.findUniqueOrThrow({ where: { normalizedEmail: 'lock@c.test' } });
    expect(u.lockedUntil!.getTime()).toBeGreaterThan(Date.now());
    expect(await prisma.auditLog.count({ where: { action: 'auth.account_locked' } })).toBe(1);
    await prisma.user.update({ where: { id: u.id }, data: { lockedUntil: new Date(Date.now() - 1000) } });
    await rawLogin('lock@c.test', TEST_PASSWORD).expect(200);
  });
  it('limitation de débit : par e-mail (12 / 15 min) et par origine', async () => {
    let limited = false;
    for (let i = 0; i < 14; i++) { const r = await rawLogin('flood@c.test', 'x'.repeat(12)); if (r.status === 429) { limited = true; break; } }
    expect(limited).toBe(true);
    await prisma.rateLimitEvent.deleteMany({});
    limited = false;
    for (let i = 0; i < 45; i++) { const r = await rawLogin(`ip${i}@c.test`, 'x'.repeat(12)); if (r.status === 429) { limited = true; break; } }
    expect(limited).toBe(true);
  });
  it('mot de passe oublié : réponse neutre, lien à usage unique, haché en base, sessions fermées, ancien mot de passe invalide', async () => {
    const c = await login('forget@c.test', 'client');
    const a = await http().post('/v1/auth/password/forgot').send({ email: 'forget@c.test' });
    const b = await http().post('/v1/auth/password/forgot').send({ email: 'unknown@c.test' });
    expect(a.status).toBe(202); expect(a.status).toBe(b.status); expect(a.body).toEqual(b.body);
    expect(mail.lastTo('unknown@c.test')).toBeUndefined();
    const token = linkToken('forget@c.test');
    const row = await prisma.passwordToken.findFirstOrThrow();
    expect(row.tokenHash).toBe(sha256(token));
    expect(row.tokenHash).not.toContain(token);
    await http().post('/v1/auth/password/reset').send({ token, password: 'Nouveau-Mot-De-Passe-77' }).expect(200);
    expect((await http().post('/v1/auth/password/reset').send({ token, password: 'Autre-Mot-De-Passe-88' })).status).toBe(400); // usage unique
    expect((await api(c, 'get', '/v1/me')).status).toBe(401); // anciennes sessions fermees
    expect((await rawLogin('forget@c.test', TEST_PASSWORD)).status).toBe(401);
    await rawLogin('forget@c.test', 'Nouveau-Mot-De-Passe-77').expect(200);
    expect(await prisma.auditLog.count({ where: { action: 'auth.password_reset' } })).toBe(1);
  });
  it('lien expiré ou inconnu = refusé ; usage concurrent = un seul gagnant', async () => {
    await login('exp@c.test', 'client');
    await http().post('/v1/auth/password/forgot').send({ email: 'exp@c.test' }).expect(202);
    const token = linkToken('exp@c.test');
    await prisma.passwordToken.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await http().post('/v1/auth/password/reset').send({ token, password: GOOD })).status).toBe(400);
    expect((await http().post('/v1/auth/password/reset').send({ token: 'x'.repeat(43), password: GOOD })).status).toBe(400);
    await prisma.passwordToken.updateMany({ data: { expiresAt: new Date(Date.now() + 60_000), usedAt: null } });
    const rs = await Promise.all([1, 2, 3].map((i) => http().post('/v1/auth/password/reset').send({ token, password: `Mot-De-Passe-Concurrent-${i}` })));
    expect(rs.filter((r) => r.status === 200)).toHaveLength(1);
  });
  it('compte migré sans mot de passe : connexion refusée et lien de définition envoyé ; aucune donnée perdue', async () => {
    const u = await prisma.user.create({ data: { email: 'old@c.test', normalizedEmail: 'old@c.test', emailVerifiedAt: new Date() } });
    const A = await mkMerchant('shop-old');
    const prog = await prisma.loyaltyProgram.findFirstOrThrow({ where: { merchantId: A.id } });
    await prisma.loyaltyCard.create({ data: { userId: u.id, merchantId: A.id, programId: prog.id, qrToken: 'q'.repeat(30), backupCode: 'ABCDEFGHJK', stampCount: 7 } });
    expect((await rawLogin('old@c.test', GOOD)).status).toBe(401);
    const token = linkToken('old@c.test');
    await http().post('/v1/auth/password/reset').send({ token, password: GOOD }).expect(200);
    const c = await rawLogin('old@c.test', GOOD).expect(200);
    expect(c.body.kind).toBe('CLIENT');
    expect((await prisma.loyaltyCard.findFirstOrThrow({ where: { userId: u.id } })).stampCount).toBe(7);
  });
  it('changement de mot de passe : ancien mot de passe exigé ; les autres sessions sont fermées', async () => {
    const c1 = await login('chg@c.test', 'client');
    const c2 = await login('chg@c.test', 'client');
    expect((await api(c1, 'post', '/v1/auth/password/change').send({ currentPassword: 'Faux-mot-de-passe-1', newPassword: GOOD })).status).toBe(400);
    await api(c1, 'post', '/v1/auth/password/change').send({ currentPassword: TEST_PASSWORD, newPassword: GOOD }).expect(200);
    expect((await api(c1, 'get', '/v1/me')).status).toBe(200);
    expect((await api(c2, 'get', '/v1/me')).status).toBe(401);
  });
  it('invitation d’une personne sans compte : lien de définition, puis accès pro actif (et seulement par ce lien)', async () => {
    const w = await world();
    await api(w.managerA, 'post', '/v1/manager/invitations').send({ email: 'Fresh@c.test', role: 'STAFF' }).expect(201);
    const m = mail.lastTo('fresh@c.test')!;
    expect(m.text).toContain('/reinitialiser?token='); expect(m.text).toContain('setup=1');
    expect((await rawLogin('fresh@c.test', GOOD, 'pro')).status).toBe(401); // pas encore de mot de passe
    await http().post('/v1/auth/password/reset').send({ token: linkToken('fresh@c.test'), password: GOOD }).expect(200);
    const r = await rawLogin('fresh@c.test', GOOD, 'pro').expect(200);
    const me = await api({ cookie: (r.headers['set-cookie'] as unknown as string[])[0].split(';')[0], csrf: r.body.csrfToken, kind: 'PRO' }, 'get', '/v1/me').expect(200);
    expect(me.body).toMatchObject({ role: 'STAFF', merchant: { id: w.A.id } });
  });
  it('usurpation d’e-mail : s’inscrire avec l’e-mail d’une personne invitée ne donne aucun rôle', async () => {
    const w = await world();
    await api(w.managerA, 'post', '/v1/manager/invitations').send({ email: 'victim@c.test', role: 'MANAGER' }).expect(201);
    expect((await http().post('/v1/auth/register').send({ email: 'victim@c.test', password: GOOD })).status).toBe(409);
    expect(await prisma.membership.count({ where: { user: { normalizedEmail: 'victim@c.test' } } })).toBe(0);
  });
  it('e-mail normalisé : mêmes comptes quelle que soit la casse', async () => {
    await login('Case@C.test', 'client');
    await login('case@c.TEST', 'client');
    expect(await prisma.user.count()).toBe(1);
  });
});

describe('T12 nouveau téléphone', () => {
  beforeEach(async () => { await resetDb(); });
  it('T12 : reconnexion avec le même e-mail = mêmes cartes et mêmes soldes', async () => {
    const A = await mkMerchant('shop-a'); await mkMember(A.id, 'st@t.test', 'STAFF');
    const staff = await login('st@t.test', 'pro');
    const { client, card } = await joinCard('phone@c.test', 'shop-a');
    for (let i = 0; i < 4; i++) await buy(staff, card.id).expect(200);
    await api(client, 'post', '/v1/auth/logout').expect(204);
    expect((await api(client, 'get', '/v1/me/cards')).status).toBe(401);
    const fresh = await login('phone@c.test', 'client'); // "nouveau telephone"
    const cards = await api(fresh, 'get', '/v1/me/cards').expect(200);
    expect(cards.body).toHaveLength(1);
    expect(cards.body[0]).toMatchObject({ id: card.id, stampCount: 4 });
    const detail = await api(fresh, 'get', `/v1/me/cards/${card.id}`).expect(200);
    expect(detail.body.qrToken).toBe(card.qrToken);
    expect(detail.body.history).toHaveLength(4);
  });
});

describe('T09 isolation (commerces et clients)', () => {
  let w: World;
  beforeEach(async () => { w = await world(); });

  it('QR scanné hors commerce : message « autre commerce », aucune donnée de la carte', async () => {
    const { card } = await joinCard('iso@c.test', w.A.slug, 'Secret');
    const r = await api(w.staffB, 'post', '/v1/pro/cards/resolve').send({ qr: card.qrToken });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('AUTRE_COMMERCE');
    expect(JSON.stringify(r.body)).not.toMatch(/Secret|iso@c\.test|stampCount/);
  });
  it('code de secours d’un autre commerce = carte inconnue', async () => {
    const { card } = await joinCard('iso2@c.test', w.A.slug);
    const r = await api(w.staffB, 'post', '/v1/pro/cards/resolve').send({ code: card.backupCode });
    expect(r.status).toBe(404);
    expect(r.body.code).toBe('CARTE_INCONNUE');
  });
  it('IDOR : lecture, achat, cadeau et correction sur une carte/opération d’un autre commerce refusés (ID forgé)', async () => {
    const { card } = await joinCard('iso3@c.test', w.A.slug);
    for (let i = 0; i < 10; i++) await buy(w.staffA, card.id).expect(200);
    const rw = await prisma.reward.findFirstOrThrow({ where: { cardId: card.id } });
    const op = await prisma.loyaltyOperation.findFirstOrThrow({ where: { cardId: card.id }, orderBy: { seq: 'desc' } });
    expect((await api(w.staffB, 'get', `/v1/pro/cards/${card.id}`)).status).toBe(404);
    expect((await buy(w.staffB, card.id)).status).toBe(404);
    expect((await api(w.staffB, 'post', `/v1/pro/rewards/${rw.id}/redeem`, key())).status).toBe(404);
    expect((await api(w.managerB, 'post', `/v1/manager/operations/${op.id}/reverse`, key()).send({ reason: 'forgé' })).status).toBe(404);
    expect(await prisma.loyaltyOperation.count({ where: { cardId: card.id } })).toBe(10);
    expect((await prisma.reward.findUniqueOrThrow({ where: { id: rw.id } })).status).toBe('AVAILABLE');
  });
  it('merchant_id fourni par le client est ignoré (contexte dérivé de la session)', async () => {
    const { card } = await joinCard('iso4@c.test', w.A.slug);
    const r = await api(w.staffB, 'post', `/v1/pro/cards/${card.id}/purchases?merchantId=${w.A.id}`, key()).send({ merchantId: w.A.id });
    expect(r.status).toBe(404);
  });
  it('client A ne lit pas la carte du client B (lecture) et rejoindre ne touche pas celle de l’autre', async () => {
    const a = await joinCard('ca@c.test', w.A.slug); const b = await joinCard('cb@c.test', w.A.slug);
    expect((await api(a.client, 'get', `/v1/me/cards/${b.card.id}`)).status).toBe(404);
    const list = await api(a.client, 'get', '/v1/me/cards').expect(200);
    expect(list.body.map((c: { id: string }) => c.id)).toEqual([a.card.id]);
  });
  it('un client ne peut ni ajouter de tampon, ni utiliser les routes pro / gérant / admin', async () => {
    const { client, card } = await joinCard('cl@c.test', w.A.slug);
    expect((await buy(client, card.id)).status).toBe(403);
    expect((await api(client, 'post', '/v1/pro/cards/resolve').send({ qr: card.qrToken })).status).toBe(403);
    expect((await api(client, 'get', '/v1/manager/team')).status).toBe(403);
    expect((await api(client, 'get', '/v1/admin/merchants')).status).toBe(403);
  });
  it('un salarié (non gérant) n’a accès ni à l’équipe, ni aux stats, ni à l’export', async () => {
    for (const u of ['/v1/manager/team', '/v1/manager/stats', '/v1/manager/export.csv', '/v1/manager/operations']) {
      expect((await api(w.staffA, 'get', u)).status).toBe(403);
    }
  });
  it('endpoints protégés sans session = 401', async () => {
    for (const [m, u] of [['get', '/v1/me/cards'], ['post', '/v1/pro/cards/resolve'], ['get', '/v1/manager/stats'], ['get', '/v1/admin/merchants']] as const) {
      expect((await api(null, m, u)).status).toBe(401);
    }
  });
  it('stats, équipe, opérations, export : strictement limités au commerce de la session', async () => {
    const a = await joinCard('ea@c.test', w.A.slug, 'ClientAAA'); const b = await joinCard('eb@c.test', w.B.slug, 'ClientBBB');
    await buy(w.staffA, a.card.id).expect(200); await buy(w.staffB, b.card.id).expect(200); await buy(w.staffB, b.card.id).expect(200);
    const sa = await api(w.managerA, 'get', '/v1/manager/stats').expect(200);
    const sb = await api(w.managerB, 'get', '/v1/manager/stats').expect(200);
    expect(sa.body).toMatchObject({ signups: 1, purchasesValidated: 1, rewardsEarned: 0, rewardsRedeemed: 0 });
    expect(sb.body).toMatchObject({ signups: 1, purchasesValidated: 2 });
    const csvA = (await api(w.managerA, 'get', '/v1/manager/export.csv').expect(200)).text;
    expect(csvA).toContain('ClientAAA');
    expect(csvA).not.toContain('ClientBBB');
    expect(csvA).not.toContain('staff-b');
    const team = await api(w.managerA, 'get', '/v1/manager/team').expect(200);
    expect(JSON.stringify(team.body)).not.toContain('-b@t.test');
    const ops = await api(w.managerA, 'get', '/v1/manager/operations').expect(200);
    expect(ops.body).toHaveLength(1);
  });
  it('export CSV : injection de formules neutralisée', async () => {
    const { card } = await joinCard('inj@c.test', w.A.slug, '=HYPERLINK("http://evil","x")');
    await buy(w.staffA, card.id).expect(200);
    const csv = (await api(w.managerA, 'get', '/v1/manager/export.csv').expect(200)).text;
    expect(csv).not.toMatch(/,"=HYPERLINK/);
    expect(csv).toContain(`"'=HYPERLINK(""http://evil"",""x"")"`);
  });
  it('anti-bruteforce du code de secours : blocage après 10 échecs', async () => {
    let blocked = false;
    for (let i = 0; i < 14; i++) {
      const r = await api(w.staffA, 'post', '/v1/pro/cards/resolve').send({ code: `ZZZZZ${String(i).padStart(5, '2')}` });
      if (r.status === 429) { blocked = true; break; }
    }
    expect(blocked).toBe(true);
  });
});

describe('T10 révocation immédiate + invitations', () => {
  let w: World;
  beforeEach(async () => { w = await world(); });

  it('T10 : salarié révoqué = ancienne session refusée immédiatement (API), sans reconnexion', async () => {
    const { card } = await joinCard('rv@c.test', w.A.slug);
    await buy(w.staffA, card.id).expect(200);
    const team = await api(w.managerA, 'get', '/v1/manager/team').expect(200);
    const m = team.body.members.find((x: { email: string }) => x.email === 'staff-a@t.test');
    await api(w.managerA, 'delete', `/v1/manager/members/${m.id}`).expect(204);
    const r = await buy(w.staffA, card.id);
    expect(r.status).toBe(401); // sessions pro fermees
    expect((await api(w.staffA, 'get', '/v1/pro/history')).status).toBe(401);
    expect(await prisma.loyaltyOperation.count({ where: { cardId: card.id } })).toBe(1);
    // Une nouvelle connexion n'ouvre plus d'espace pro.
    await prisma.rateLimitEvent.deleteMany({});
    const v = await rawLogin('staff-a@t.test', TEST_PASSWORD, 'pro');
    expect(v.status).toBe(403);
  });
  it('T10 : même sans fermeture de session, la révocation du rôle bloque (droits relus à chaque requête)', async () => {
    const { card } = await joinCard('rv2@c.test', w.A.slug);
    await prisma.membership.updateMany({ where: { userId: w.staffAUserId }, data: { status: 'REVOKED', revokedAt: new Date() } });
    const r = await buy(w.staffA, card.id);
    expect(r.status).toBe(403);
    expect(await prisma.loyaltyOperation.count()).toBe(0);
  });
  it('fermer les sessions perdues d’un salarié sans retirer son rôle', async () => {
    const team = await api(w.managerA, 'get', '/v1/manager/team').expect(200);
    const m = team.body.members.find((x: { email: string }) => x.email === 'staff-a@t.test');
    const r = await api(w.managerA, 'post', `/v1/manager/members/${m.id}/sessions/revoke`).expect(200);
    expect(r.body.revoked).toBeGreaterThanOrEqual(1);
    expect((await api(w.staffA, 'get', '/v1/pro/history')).status).toBe(401);
    expect((await login('staff-a@t.test', 'pro')).kind).toBe('PRO'); // peut se reconnecter
  });
  it('un gérant ne peut pas révoquer son propre accès ni celui d’un autre commerce', async () => {
    const team = await api(w.managerA, 'get', '/v1/manager/team').expect(200);
    const self = team.body.members.find((x: { isSelf: boolean }) => x.isSelf);
    expect((await api(w.managerA, 'delete', `/v1/manager/members/${self.id}`)).status).toBe(403);
    const teamB = await api(w.managerB, 'get', '/v1/manager/team').expect(200);
    expect((await api(w.managerA, 'delete', `/v1/manager/members/${teamB.body.members[0].id}`)).status).toBe(404);
  });
  it('un e-mail vérifié sans invitation n’obtient aucun rôle pro ; l’invitation active l’accorde', async () => {
    await login('newbie@c.test', 'client');
    const no = await rawLogin('newbie@c.test', TEST_PASSWORD, 'pro');
    expect(no.status).toBe(403);
    expect(no.body.code).toBe('PAS_ACCES_PRO');
    await api(w.managerA, 'post', '/v1/manager/invitations').send({ email: 'Newbie@c.test', role: 'STAFF' }).expect(201);
    expect(mail.lastTo('newbie@c.test')!.subject).toContain('Invitation');
    const c = await login('newbie@c.test', 'pro');
    const me = await api(c, 'get', '/v1/me').expect(200);
    expect(me.body).toMatchObject({ kind: 'PRO', role: 'STAFF', merchant: { id: w.A.id } });
  });
  it('une invitation révoquée n’accorde rien', async () => {
    const inv = await api(w.managerA, 'post', '/v1/manager/invitations').send({ email: 'gone@c.test' }).expect(201);
    await api(w.managerA, 'delete', `/v1/manager/invitations/${inv.body.id}`).expect(204);
    await login('gone@c.test', 'client');
    expect((await rawLogin('gone@c.test', TEST_PASSWORD, 'pro')).status).toBe(403);
  });
  it('le contexte commerce vient de la session : un client e-mail identique à un salarié n’a pas de droits pro', async () => {
    const c = await login('staff-a@t.test', 'client'); // meme e-mail, espace client
    expect((await api(c, 'post', '/v1/pro/cards/resolve').send({ qr: 'x'.repeat(30) })).status).toBe(403);
  });
});

describe('sessions, CSRF, en-têtes', () => {
  beforeEach(async () => { await resetDb(); });
  it('cookie HttpOnly + SameSite ; session stockée hachée', async () => {
    const r = await http().post('/v1/auth/register').send({ email: 'ck@c.test', password: GOOD }).expect(201);
    const ck = (r.headers['set-cookie'] as unknown as string[])[0];
    expect(ck).toMatch(/HttpOnly/i); expect(ck).toMatch(/SameSite=Lax/i);
    const token = ck.split(';')[0].split('=')[1];
    const rows = await prisma.session.findMany();
    expect(rows.some((s) => s.tokenHash === token)).toBe(false);
  });
  it('écriture sans jeton CSRF = refusée ; origine étrangère = refusée', async () => {
    const c = await login('csrf@c.test', 'client');
    const noCsrf = await http().post('/v1/me/data-requests').set('Cookie', c.cookie).send({ kind: 'ACCESS' });
    expect(noCsrf.status).toBe(403); expect(noCsrf.body.code).toBe('CSRF_INVALIDE');
    const bad = await http().post('/v1/me/data-requests').set('Cookie', c.cookie).set('X-CSRF-Token', c.csrf).set('Origin', 'https://evil.example').send({ kind: 'ACCESS' });
    expect(bad.status).toBe(403);
    await http().post('/v1/me/data-requests').set('Cookie', c.cookie).set('X-CSRF-Token', c.csrf).send({ kind: 'ACCESS' }).expect(202);
  });
  it('session expirée ou déconnectée = 401 « session expirée »', async () => {
    const c = await login('exp@c.test', 'client');
    await prisma.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    const r = await api(c, 'get', '/v1/me/cards');
    expect(r.status).toBe(401); expect(r.body.code).toBe('SESSION_EXPIREE');
  });
  it('en-têtes de sécurité présents', async () => {
    const r = await http().get('/v1/public/merchants/inconnu');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['x-powered-by']).toBeUndefined();
    expect(r.headers['content-security-policy']).toContain("frame-ancestors 'none'");
  });
  it('page publique : aucune donnée client, commerce inconnu = 404', async () => {
    await mkMerchant('pub');
    const r = await http().get('/v1/public/merchants/pub').expect(200);
    expect(r.body).toMatchObject({ slug: 'pub', joinOpen: true, threshold: 10 });
    expect((await http().get('/v1/public/merchants/zzz')).status).toBe(404);
  });
});

describe('Art Vision super admin (P5)', () => {
  beforeEach(async () => { await resetDb(); await prisma.user.create({ data: { email: 'root@av.test', normalizedEmail: 'root@av.test', emailVerifiedAt: new Date(), isPlatformAdmin: true } }); });

  it('un non-admin ne peut pas ouvrir l’espace admin', async () => {
    await login('nobody@c.test', 'client');
    expect((await rawLogin('nobody@c.test', TEST_PASSWORD, 'admin')).status).toBe(403);
  });
  it('super admin : e-mail + mot de passe (aucun MFA) ; routes admin ouvertes ; aucun secret exposé ; échecs journalisés', async () => {
    const c = await login('root@av.test', 'admin');
    expect((await api(c, 'get', '/v1/admin/merchants')).status).toBe(200);
    expect(JSON.stringify((await api(c, 'get', '/v1/me')).body)).not.toMatch(/argon2|passwordHash|totp/i);
    expect((await api(c, 'post', '/v1/admin/mfa/enroll')).status).toBe(404); // MFA supprime
    expect((await rawLogin('root@av.test', 'Faux-mot-de-passe-1', 'admin')).status).toBe(401);
    expect(await prisma.auditLog.count({ where: { action: 'auth.login_failed' } })).toBe(1);
    const logs = JSON.stringify(await prisma.auditLog.findMany());
    expect(logs).not.toMatch(/argon2|Faux-mot-de-passe|Test-Passw0rd/);
  });
  it('création, branding, activation (seuil verrouillé), suspension, fermeture, audit', async () => {
    const admin = await loginAdmin('root@av.test');
    const created = await api(admin, 'post', '/v1/admin/merchants').send({
      slug: 'cafe-test', name: 'Café Test', offerText: 'Dix cafés = un offert', termsText: 'Conditions du programme de test',
      rewardLabel: 'Un café offert', eligibilityText: 'Un café payé', managerEmail: 'boss@cafe.test', threshold: 10 }).expect(201);
    const id = created.body.id;
    expect((await api(admin, 'post', '/v1/admin/merchants').send({ slug: 'cafe-test', name: 'Dup', offerText: 'xxx', termsText: 'yyy', rewardLabel: 'zz', eligibilityText: 'abc' })).status).toBe(409);
    expect((await api(admin, 'post', '/v1/admin/merchants').send({ slug: 'Bad Slug!', name: 'X', offerText: 'xxx', termsText: 'yyy', rewardLabel: 'zz', eligibilityText: 'abc' })).status).toBe(400);
    // EN_PREPARATION : la page publique n'ouvre pas d'inscription reelle
    expect((await http().get('/v1/public/merchants/cafe-test')).body).toMatchObject({ status: 'PREPARATION', joinOpen: false });
    await api(admin, 'patch', `/v1/admin/merchants/${id}`).send({ primaryColor: '#123456', threshold: 8 }).expect(200); // seuil modifiable avant activation
    await api(admin, 'post', `/v1/admin/merchants/${id}/status`).send({ status: 'ACTIVE' }).expect(200);
    const locked = await api(admin, 'patch', `/v1/admin/merchants/${id}`).send({ threshold: 5 });
    expect(locked.status).toBe(409); expect(locked.body.code).toBe('REGLES_VERROUILLEES');
    expect((await api(admin, 'post', `/v1/admin/merchants/${id}/status`).send({ status: 'PREPARATION' })).status).toBe(409);
    await api(admin, 'post', `/v1/admin/merchants/${id}/status`).send({ status: 'SUSPENDED' }).expect(200);
    await api(admin, 'post', `/v1/admin/merchants/${id}/status`).send({ status: 'ACTIVE' }).expect(200);
    await api(admin, 'post', `/v1/admin/merchants/${id}/status`).send({ status: 'CLOSED' }).expect(200);
    expect((await api(admin, 'post', `/v1/admin/merchants/${id}/status`).send({ status: 'ACTIVE' })).status).toBe(409); // FERME definitif
    const audit = await api(admin, 'get', `/v1/admin/audit?merchantId=${id}`).expect(200);
    expect(audit.body.map((a: { action: string }) => a.action)).toEqual(expect.arrayContaining(['merchant.created', 'merchant.updated', 'merchant.status_changed']));
    // le gérant désigné obtient son accès via l'invitation
    expect((await login('boss@cafe.test', 'pro')).kind).toBe('PRO');
  });
  it('deux commerces isolés de bout en bout + QR public PNG/SVG et affiche A5 (URL stable, pas de QR fictif)', async () => {
    const admin = await loginAdmin('root@av.test');
    const mk = (slug: string) => api(admin, 'post', '/v1/admin/merchants').send({ slug, name: `Nom ${slug}`, offerText: 'Offre <script>', termsText: 'Conditions', rewardLabel: 'Cadeau', eligibilityText: 'Achat', managerEmail: `m@${slug}.test` }).expect(201);
    const a = (await mk('alpha')).body.id; await mk('beta');
    const svg = await api(admin, 'get', `/v1/admin/merchants/${a}/qr.svg`).buffer(true).parse(bin).expect(200);
    const svgText = (svg.body as Buffer).toString();
    expect(svg.headers['content-type']).toContain('image/svg+xml');
    expect(svgText).toContain('<svg');
    const png = await api(admin, 'get', `/v1/admin/merchants/${a}/qr.png`).buffer(true).parse(bin).expect(200);
    expect((png.body as Buffer).subarray(1, 4).toString()).toBe('PNG');
    const poster = await api(admin, 'get', `/v1/admin/merchants/${a}/poster.svg?title=${encodeURIComponent('<b>Hack</b>')}`).buffer(true).parse(bin).expect(200);
    const posterText = (poster.body as Buffer).toString();
    expect(posterText).toContain('width="148mm"');
    expect(posterText).not.toContain('<b>Hack</b>'); // texte echappe
    expect((await prisma.auditLog.count({ where: { action: 'qr.downloaded' } }))).toBe(2);
  });
});

describe('Upload de logo sécurisé', () => {
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  beforeEach(async () => { await resetDb(); await prisma.user.create({ data: { email: 'root@av.test', normalizedEmail: 'root@av.test', emailVerifiedAt: new Date(), isPlatformAdmin: true } }); });

  it('PNG valide accepté, servi avec en-têtes inertes ; SVG, faux type, trop gros, non-admin refusés', async () => {
    const m = await mkMerchant('logo-shop');
    const admin = await loginAdmin('root@av.test');
    const up = (buf: Buffer, ct: string, c = admin) => api(c, 'post', `/v1/admin/merchants/${m.id}/logo`).set('Content-Type', ct).send(buf);
    const ok = await up(PNG, 'image/png').expect(200);
    expect(ok.body.logoUrl).toContain('/api/v1/public/merchants/logo-shop/logo?v=1');
    const pub = await http().get('/v1/public/merchants/logo-shop/logo').buffer(true).parse(bin).expect(200);
    expect(pub.headers['content-type']).toBe('image/png');
    expect(pub.headers['x-content-type-options']).toBe('nosniff');
    expect(pub.headers['content-security-policy']).toContain('sandbox');
    expect((pub.body as Buffer).equals(PNG)).toBe(true);
    expect((await http().get('/v1/public/merchants/logo-shop')).body.logoUrl).toContain('logo?v=1');

    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    expect((await up(svg, 'image/svg+xml')).status).toBe(415);
    expect((await up(svg, 'image/png')).status).toBe(415);               // faux type : signature invalide
    expect((await up(Buffer.concat([PNG.subarray(0, 8), Buffer.alloc(600 * 1024)]), 'image/png')).status).toBe(413);
    expect((await up(Buffer.from('GIF89a....'), 'image/jpeg')).status).toBe(415);
    const staff = await mkMember(m.id, 'st@x.test', 'MANAGER'); void staff;
    const pro = await login('st@x.test', 'pro');
    expect((await up(PNG, 'image/png', pro)).status).toBe(403);
    expect(await prisma.auditLog.count({ where: { action: 'merchant.logo_uploaded' } })).toBe(1);

    await api(admin, 'delete', `/v1/admin/merchants/${m.id}/logo`).expect(204);
    expect((await http().get('/v1/public/merchants/logo-shop/logo')).status).toBe(404);
  });
});

describe('Dashboard gérant : série quotidienne et clients', () => {
  let w: World;
  beforeEach(async () => { w = await world(); });
  it('série quotidienne cohérente avec les achats, limitée au commerce, période bornée', async () => {
    const a = await joinCard('d1@c.test', w.A.slug, 'Dora'); const b = await joinCard('d2@c.test', w.B.slug, 'Boris');
    for (let i = 0; i < 3; i++) await buy(w.staffA, a.card.id).expect(200);
    await buy(w.staffB, b.card.id).expect(200);
    const d = await api(w.managerA, 'get', '/v1/manager/stats/daily').expect(200);
    expect(d.body.at(-1)).toMatchObject({ purchases: 3, signups: 1 });
    expect(d.body.reduce((s: number, r: { purchases: number }) => s + r.purchases, 0)).toBe(3);
    expect((await api(w.managerA, 'get', '/v1/manager/stats/daily?from=2020-01-01&to=2026-01-01')).status).toBe(400);
    expect((await api(w.staffA, 'get', '/v1/manager/stats/daily')).status).toBe(403);
  });
  it('liste clients : sans e-mail, isolée, recherche par prénom', async () => {
    await joinCard('cust-a@c.test', w.A.slug, 'Camille'); await joinCard('cust-b@c.test', w.B.slug, 'Zoé');
    const r = await api(w.managerA, 'get', '/v1/manager/customers').expect(200);
    expect(r.body).toHaveLength(1);
    expect(JSON.stringify(r.body)).not.toMatch(/@|Zoé/);
    expect(r.body[0]).toMatchObject({ firstName: 'Camille', stampCount: 0, rewardsAvailable: 0 });
    expect((await api(w.managerA, 'get', '/v1/manager/customers?q=cam')).body).toHaveLength(1);
    expect((await api(w.managerA, 'get', '/v1/manager/customers?q=zzz')).body).toHaveLength(0);
    expect((await api(w.staffA, 'get', '/v1/manager/customers')).status).toBe(403);
  });
});
