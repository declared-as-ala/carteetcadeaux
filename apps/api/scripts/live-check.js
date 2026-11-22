/* Verification de bout en bout d'un deploiement (HTTPS + WebSocket). Usage :
 *   BASE_URL=https://domaine DEMO_PASSWORD=... ADMIN_PASSWORD=... node scripts/live-check.js
 * Ne journalise aucun secret. Effectue UN achat de demonstration sur client6 de Cafe Jasmin. */
const { io } = require('socket.io-client');
const BASE = process.env.BASE_URL, PW = process.env.DEMO_PASSWORD, APW = process.env.ADMIN_PASSWORD;
const out = []; const ok = (n, c, d = '') => { out.push(`${c ? 'PASS' : 'FAIL'}  ${n}${d ? ' — ' + d : ''}`); return c; };

async function login(email, password, space) {
  const r = await fetch(`${BASE}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, space }) });
  const body = await r.json().catch(() => ({}));
  const cookie = (r.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ');
  return { status: r.status, csrf: body.csrfToken, cookie, body, setCookie: r.headers.getSetCookie?.() ?? [] };
}
const call = (s, method, path, extra = {}) => fetch(`${BASE}/api${path}`, { method, headers: { cookie: s.cookie, 'x-csrf-token': s.csrf, 'content-type': 'application/json', ...extra } }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
const sock = (s) => new Promise((res, rej) => { const k = io(BASE, { path: '/api/socket.io', extraHeaders: { cookie: s.cookie }, reconnection: false, transports: ['websocket'] }); k.on('ready', () => res(k)); k.on('connect_error', (e) => rej(e)); setTimeout(() => rej(new Error('timeout')), 15000); });
const until = async (f, ms = 8000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) return false; await new Promise((r) => setTimeout(r, 50)); } return true; };

(async () => {
  const bad = await login('ghost@demo.test', 'Mauvais-mot-de-passe-1', 'client');
  ok('mauvais identifiants = 401 neutre', bad.status === 401 && bad.setCookie.length === 0);

  const staff = await login('salarie1.jasmin@demo.test', PW, 'pro'); ok('connexion salarié (mot de passe)', staff.status === 200);
  const mgr = await login('gerant.jasmin@demo.test', PW, 'pro'); ok('connexion gérant (mot de passe)', mgr.status === 200);
  const cli = await login('client6.jasmin@demo.test', PW, 'client'); ok('connexion client (mot de passe)', cli.status === 200);
  const adm = await login('admin@demo.test', APW, 'admin'); ok('connexion Super Admin (mot de passe, sans MFA)', adm.status === 200);
  ok('cookie de session HttpOnly + Secure', /HttpOnly/i.test(staff.setCookie[0] ?? '') && /Secure/i.test(staff.setCookie[0] ?? ''));
  ok('admin : routes admin accessibles', (await call(adm, 'GET', '/v1/admin/merchants')).status === 200);
  ok('salarié : routes admin refusées', (await call(staff, 'GET', '/v1/admin/merchants')).status === 403);
  ok('salarié : routes gérant refusées', (await call(staff, 'GET', '/v1/manager/team')).status === 403);

  const cards = (await call(cli, 'GET', '/v1/me/cards')).body; const card = cards.find((c) => c.merchant.slug === 'cafe-jasmin') ?? cards[0];
  const detail = (await call(cli, 'GET', `/v1/me/cards/${card.id}`)).body; const before = detail.stampCount;
  ok('carte du client chargée', !!card && typeof before === 'number', `${before} tampon(s)`);

  const sc = await sock(cli).catch((e) => null); ok('WebSocket client (wss) connecté', !!sc);
  const sm = await sock(mgr).catch(() => null); ok('WebSocket gérant (wss) connecté', !!sm);
  const sa = await sock(adm).catch(() => null); ok('WebSocket admin (wss) connecté', !!sa);
  const unauth = await new Promise((res) => { const k = io(BASE, { path: '/api/socket.io', reconnection: false, transports: ['websocket'] }); k.on('ready', () => res(false)); k.on('connect_error', () => res(true)); setTimeout(() => res(true), 8000); });
  ok('WebSocket sans session refusé', unauth);

  const gc = [], gm = [];
  sc?.on('card.updated', (d) => gc.push(d)); sm?.on('ops.created', (d) => gm.push(d));
  const k = `live-check-${Date.now()}`;
  const buy = await call(staff, 'POST', `/v1/pro/cards/${card.id}/purchases`, { 'idempotency-key': k }); ok('achat validé par le salarié (REST)', buy.status === 200, `${buy.body.stampsAfter} tampon(s)`);
  ok('client reçoit card.updated en direct', await until(() => gc.length === 1));
  ok('gérant reçoit ops.created en direct', await until(() => gm.length === 1));
  ok('tampons exacts côté événement', gc[0]?.stampCount === before + 1);
  const replay = await call(staff, 'POST', `/v1/pro/cards/${card.id}/purchases`, { 'idempotency-key': k });
  await new Promise((r) => setTimeout(r, 1500));
  ok('rejeu de la même clé : pas de doublon (1 événement)', replay.status === 200 && gc.length === 1);
  const after = (await call(cli, 'GET', `/v1/me/cards/${card.id}`)).body.stampCount; ok('état REST cohérent avec l’événement', after === before + 1);

  [sc, sm, sa].forEach((s) => s?.close());
  console.log(out.join('\n'));
  process.exit(out.some((l) => l.startsWith('FAIL')) ? 1 : 0);
})().catch((e) => { console.log(out.join('\n')); console.log('ERREUR', e.message); process.exit(1); });
