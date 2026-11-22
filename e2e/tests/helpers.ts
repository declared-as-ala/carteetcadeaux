import { APIRequestContext, Page, expect } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';

/**
 * Cibles : local (API :4000 + web :3000, e-mails dans apps/api/.dev-mails, base :5461/av_dev)
 *          staging (E2E_BASE_URL=https://…, E2E_MAILPIT=http://…, E2E_DATABASE_URL=…)
 *
 * Mots de passe : JAMAIS dans le depot. Les comptes de demonstration sont crees par `seed.ts` avec
 *   DEMO_PASSWORD (= E2E_PASSWORD) et ADMIN_INITIAL_PASSWORD (= E2E_ADMIN_PASSWORD).
 */
export const MAILS = join(__dirname, '..', '..', 'apps', 'api', '.dev-mails');
export const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://av:av_dev_password@localhost:5461/av_dev';
export const MAILPIT = process.env.E2E_MAILPIT;
export const SHOTS = join(__dirname, '..', 'screenshots');

function need(name: string) {
  const v = process.env[name];
  if (!v) throw new Error(`Variable d'environnement ${name} requise (mot de passe des comptes de démonstration : voir docs/DEMO_ACCOUNTS.md)`);
  return v;
}
export const PASSWORD = () => need('E2E_PASSWORD');
export const ADMIN_PASSWORD = () => need('E2E_ADMIN_PASSWORD');
/** Mot de passe des comptes clients crees par les tests (jetables, domaine .test). */
export const CLIENT_PASSWORD = 'E2e-Client-Passw0rd-42';

export async function resetLimits() {
  const c = new Client({ connectionString: DB }); await c.connect();
  await c.query('DELETE FROM rate_limit_events'); await c.query("UPDATE users SET failed_login_count = 0, locked_until = NULL"); await c.end();
}

/** Test uniquement : le compte admin de demo n'a pas a changer son mot de passe pendant les parcours automatises. */
export async function prepareAdmin() {
  const c = new Client({ connectionString: DB }); await c.connect();
  await c.query("UPDATE users SET must_change_password = false WHERE normalized_email = 'admin@demo.test'"); await c.end();
}

/** Dernier lien (reinitialisation / definition) envoye a une adresse. */
export async function lastLink(email: string): Promise<string> {
  for (let i = 0; i < 25; i++) {
    let text: string | undefined;
    if (MAILPIT) {
      const s = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)).json() as { messages?: { ID: string }[] };
      const id = s.messages?.[0]?.ID;
      if (id) text = ((await (await fetch(`${MAILPIT}/api/v1/message/${id}`)).json()) as { Text: string }).Text;
    } else {
      for (const f of readdirSync(MAILS).sort().reverse()) {
        const m = JSON.parse(readFileSync(join(MAILS, f), 'utf8'));
        if (m.to === email.toLowerCase() && /\/reinitialiser\?token=/.test(m.text)) { text = m.text; break; }
      }
    }
    const hit = text && /(https?:\/\/\S+\/reinitialiser\?token=[A-Za-z0-9_\-]+(?:&setup=1)?)/.exec(text);
    if (hit) return hit[1];
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`lien introuvable pour ${email}`);
}

/** Remplit le formulaire de connexion deja affiche. */
export async function uiLogin(page: Page, email: string, password = PASSWORD()) {
  await resetLimits();
  await page.getByLabel('Adresse e-mail').fill(email);
  await page.getByLabel('Mot de passe', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Se connecter' }).click();
}

/** Formulaire de creation de compte client deja affiche. */
export async function uiRegister(page: Page, email: string, firstName: string, password = CLIENT_PASSWORD) {
  await resetLimits();
  await page.getByLabel('Adresse e-mail').fill(email);
  await page.getByLabel(/Prénom/).fill(firstName);
  await page.getByLabel('Mot de passe', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
}

export const noHScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

// ---- Appels API directs (preparation de donnees ; les assertions portent sur l'UI) ----
export interface Sess { csrf: string }
export async function apiLogin(req: APIRequestContext, email: string, space: 'client' | 'pro' | 'admin', password?: string): Promise<Sess> {
  await resetLimits();
  const r = await req.post('/api/v1/auth/login', { data: { email, password: password ?? (space === 'admin' ? ADMIN_PASSWORD() : PASSWORD()), space } });
  expect(r.status(), `connexion ${space} ${email}`).toBe(200);
  return { csrf: (await r.json()).csrfToken };
}
/** Cree un compte client jetable (inscription par mot de passe) puis rejoint le commerce. */
export async function createCardViaApi(req: APIRequestContext, email: string, slug: string, firstName = 'Client') {
  await resetLimits();
  const reg = await req.post('/api/v1/auth/register', { data: { email, password: CLIENT_PASSWORD, firstName } });
  expect(reg.status()).toBe(201);
  const s = { csrf: (await reg.json()).csrfToken as string };
  const j = await req.post('/api/v1/me/cards/join', { data: { slug }, headers: { 'X-CSRF-Token': s.csrf } });
  expect(j.status()).toBe(200);
  const cardId = (await j.json()).cardId as string;
  const d = await (await req.get(`/api/v1/me/cards/${cardId}`)).json();
  return { cardId, qrToken: d.qrToken as string, backupCode: d.backupCode as string, csrf: s.csrf };
}
export const proSession = (req: APIRequestContext, email: string) => apiLogin(req, email, 'pro');
export async function buyViaApi(req: APIRequestContext, s: Sess, cardId: string, n = 1) {
  for (let i = 0; i < n; i++) {
    const r = await req.post(`/api/v1/pro/cards/${cardId}/purchases`, { headers: { 'X-CSRF-Token': s.csrf, 'Idempotency-Key': `e2e-${Date.now()}-${i}-${Math.random().toString(36).slice(2)}` } });
    expect(r.status()).toBe(200);
  }
}
export const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
