import { APIRequestContext, Page, expect } from '@playwright/test';
import { createHmac } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';

/**
 * Cibles : local (API :4000 + web :3000, e-mails dans apps/api/.dev-mails, base :5461/av_dev)
 *          staging (E2E_BASE_URL=https://localhost:8443, E2E_MAILPIT=http://127.0.0.1:8026, E2E_DATABASE_URL=…:5462/av_staging)
 */
export const MAILS = join(__dirname, '..', '..', 'apps', 'api', '.dev-mails');
export const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://av:av_dev_password@localhost:5461/av_dev';
export const MAILPIT = process.env.E2E_MAILPIT;
export const SHOTS = join(__dirname, '..', 'screenshots');

export async function resetLimits() {
  const c = new Client({ connectionString: DB }); await c.connect();
  await c.query('DELETE FROM rate_limit_events'); await c.query('DELETE FROM otp_challenges'); await c.end();
}

/** Test uniquement : remet l enrolement MFA du compte admin de demo a zero (rejouabilite). */
export async function resetAdminMfa() {
  const c = new Client({ connectionString: DB }); await c.connect();
  await c.query("UPDATE users SET totp_secret = NULL, totp_confirmed_at = NULL WHERE normalized_email = 'admin@demo.test'"); await c.end();
}

export async function lastCode(email: string): Promise<string> {
  for (let i = 0; i < 20; i++) {
    if (MAILPIT) {
      const s = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)).json() as { messages?: { ID: string }[] };
      const id = s.messages?.[0]?.ID;
      if (id) {
        const m = await (await fetch(`${MAILPIT}/api/v1/message/${id}`)).json() as { Text: string };
        const hit = /(\d{6})/.exec(m.Text);
        if (hit) return hit[1];
      }
    } else {
      for (const f of readdirSync(MAILS).sort().reverse()) {
        const m = JSON.parse(readFileSync(join(MAILS, f), 'utf8'));
        if (m.to === email && /\d{6}/.test(m.text)) return /(\d{6})/.exec(m.text)![1];
      }
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`code introuvable pour ${email}`);
}

/** Remplit le formulaire OTP deja affiche (e-mail → code → valider). */
export async function otpLogin(page: Page, email: string, firstName?: string) {
  await resetLimits();
  if (MAILPIT) await fetch(`${MAILPIT}/api/v1/messages`, { method: 'DELETE' });
  await page.getByLabel('Adresse e-mail').fill(email);
  if (firstName) await page.getByLabel(/Prénom/).fill(firstName);
  await page.getByRole('button', { name: 'Recevoir mon code' }).click();
  await expect(page.getByLabel('Code de vérification')).toBeVisible();
  await page.getByLabel('Code de vérification').fill(await lastCode(email));
  await page.getByRole('button', { name: 'Valider' }).click();
}

export const noHScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

// ---- TOTP (RFC 6238) pour le MFA admin ----
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function b32d(s: string) {
  let bits = 0, v = 0; const out: number[] = [];
  for (const c of s.toUpperCase()) { const i = B32.indexOf(c); if (i < 0) continue; v = (v << 5) | i; bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}
export function totp(secret: string, at = Date.now()) {
  const buf = Buffer.alloc(8); buf.writeBigUInt64BE(BigInt(Math.floor(at / 30000)));
  const h = createHmac('sha1', b32d(secret)).update(buf).digest(); const o = h[h.length - 1] & 15;
  return String((((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1_000_000).padStart(6, '0');
}

// ---- Appels API directs (preparation de donnees ; les assertions portent sur l'UI) ----
export interface Sess { csrf: string }
async function apiLogin(req: APIRequestContext, email: string, space: 'client' | 'pro', firstName?: string): Promise<Sess> {
  await resetLimits();
  if (MAILPIT) await fetch(`${MAILPIT}/api/v1/messages`, { method: 'DELETE' });
  const r1 = await req.post('/api/v1/auth/otp/request', { data: { email } }); expect(r1.status()).toBe(202);
  const r2 = await req.post('/api/v1/auth/otp/verify', { data: { email, code: await lastCode(email), space, firstName } });
  expect(r2.status()).toBe(200);
  return { csrf: (await r2.json()).csrfToken };
}
export async function createCardViaApi(req: APIRequestContext, email: string, slug: string, firstName = 'Client') {
  const s = await apiLogin(req, email, 'client', firstName);
  const j = await req.post('/api/v1/me/cards/join', { data: { slug }, headers: { 'X-CSRF-Token': s.csrf } });
  expect(j.status()).toBe(200);
  const cardId = (await j.json()).cardId as string;
  const d = await (await req.get(`/api/v1/me/cards/${cardId}`)).json();
  return { cardId, qrToken: d.qrToken as string, backupCode: d.backupCode as string };
}
export async function proSession(req: APIRequestContext, email: string) { return apiLogin(req, email, 'pro'); }
export async function buyViaApi(req: APIRequestContext, s: Sess, cardId: string, n = 1) {
  for (let i = 0; i < n; i++) {
    const r = await req.post(`/api/v1/pro/cards/${cardId}/purchases`, { headers: { 'X-CSRF-Token': s.csrf, 'Idempotency-Key': `e2e-${Date.now()}-${i}-${Math.random().toString(36).slice(2)}` } });
    expect(r.status()).toBe(200);
  }
}
export const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
