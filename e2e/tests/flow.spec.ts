import { Browser, BrowserContext, Page, expect, test } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';

// Prerequis : API (:4000, NODE_ENV=development => e-mails captures dans apps/api/.dev-mails), web (:3000), seed charge.
const MAILS = join(__dirname, '..', '..', 'apps', 'api', '.dev-mails');
const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://av:av_dev_password@localhost:5461/av_dev';
const SHOTS = join(__dirname, '..', 'screenshots');

async function resetLimits() {
  const c = new Client({ connectionString: DB }); await c.connect();
  await c.query('DELETE FROM rate_limit_events'); await c.query('DELETE FROM otp_challenges'); await c.end();
}
function lastCode(email: string): string {
  const files = readdirSync(MAILS).sort().reverse();
  for (const f of files) {
    const m = JSON.parse(readFileSync(join(MAILS, f), 'utf8'));
    if (m.to === email && /\d{6}/.test(m.text)) return /(\d{6})/.exec(m.text)![1];
  }
  throw new Error('code introuvable');
}
async function otpLogin(page: Page, email: string, firstName?: string) {
  await resetLimits();
  await page.getByLabel('Adresse e-mail').fill(email);
  if (firstName) await page.getByLabel(/Prénom/).fill(firstName);
  await page.getByRole('button', { name: 'Recevoir mon code' }).click();
  await expect(page.getByLabel('Code de vérification')).toBeVisible();
  await page.waitForTimeout(400);
  await page.getByLabel('Code de vérification').fill(lastCode(email));
  await page.getByRole('button', { name: 'Valider' }).click();
}
const noHScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

const email = `e2e-${Date.now()}@demo.test`;
let backup = '';
let cardUrl = '';

test.describe.serial('Parcours complet Café Jasmin', () => {
  let staffCtx: BrowserContext; let staff: Page;
  test.beforeAll(async ({ browser }: { browser: Browser }) => { staffCtx = await browser.newContext({ viewport: { width: 390, height: 844 } }); staff = await staffCtx.newPage(); });
  test.afterAll(async () => { await staffCtx.close(); });

  test('T01 inscription : carte à zéro tampon, QR et code de secours affichés', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto('/c/cafe-jasmin');
    await expect(page.getByRole('heading', { name: 'Café Jasmin' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Créer ma carte' })).toBeVisible();
    expect(await noHScroll(page)).toBe(true);
    await page.screenshot({ path: join(SHOTS, 'commerce-360.png'), fullPage: true });
    await page.getByRole('link', { name: 'Créer ma carte' }).click();
    await expect(page.getByText(/notice de confidentialité/i).first()).toBeVisible();
    await otpLogin(page, email, 'Camille');
    await page.waitForURL(/\/mes-cartes\/.+/);
    await expect(page.getByText('0', { exact: false }).first()).toBeVisible();
    await expect(page.getByRole('img', { name: /QR code personnel/ })).toBeVisible();
    await expect(page.getByLabel('0 cadeaux disponibles')).toBeVisible();
    backup = (await page.locator('p.font-mono').innerText()).replace(/\s/g, '');
    expect(backup).toMatch(/^[A-Z0-9]{10}$/);
    cardUrl = page.url();
    expect(await noHScroll(page)).toBe(true);
    await page.screenshot({ path: join(SHOTS, 'carte-360.png'), fullPage: true });
  });

  test('T13 salarié : caméra indisponible → code de secours ; achat, double clic, hors ligne', async () => {
    await staff.goto('/pro/connexion');
    await otpLogin(staff, 'salarie.jasmin@demo.test');
    await staff.waitForURL(/\/pro\/scanner/);
    await staff.getByRole('button', { name: 'Activer la caméra' }).click();
    // Chromium headless sans périphérique : repli explicite vers le code de secours, aucun faux succès.
    await expect(staff.getByText(/Caméra (refusée|indisponible)/)).toBeVisible();
    await staff.getByLabel('Code de secours du client').fill(backup);
    await staff.getByRole('button', { name: 'Rechercher la carte' }).click();
    await expect(staff.getByRole('heading', { name: 'Camille' })).toBeVisible();
    await expect(staff.getByText('0', { exact: false }).first()).toBeVisible();
    // Le bouton reste inactif tant que l'achat payé n'est pas confirmé explicitement.
    const add = staff.getByRole('button', { name: 'Ajouter un achat' });
    await expect(add).toBeDisabled();
    await staff.getByLabel(/achat éligible réellement payé/).check();
    await expect(add).toBeEnabled();
    await staff.screenshot({ path: join(SHOTS, 'scanner-390.png'), fullPage: true });
    // T07 : double clic rapide = un seul tampon.
    await add.dblclick();
    await expect(staff.getByText(/Achat enregistré : 1 sur 10/)).toBeVisible();
    await expect(staff.locator('.font-display.text-5xl')).toContainText('1');
  });

  test('T13 hors connexion : aucune validation annoncée', async () => {
    await staff.getByLabel(/achat éligible réellement payé/).check();
    await staffCtx.setOffline(true);
    await expect(staff.getByText(/Hors connexion/)).toBeVisible();
    await expect(staff.getByRole('button', { name: 'Ajouter un achat' })).toBeDisabled();
    await staffCtx.setOffline(false);
    await expect(staff.getByRole('button', { name: 'Ajouter un achat' })).toBeEnabled();
  });

  test('10 achats puis cadeau utilisé une seule fois ; la carte du client se met à jour', async ({ page }) => {
    for (let i = 0; i < 9; i++) {
      const cb = staff.getByLabel(/achat éligible réellement payé/);
      if (!(await cb.isChecked())) await cb.check();
      await staff.getByRole('button', { name: 'Ajouter un achat' }).click();
      await expect(staff.getByText(new RegExp(i === 8 ? 'Dixième achat validé' : `Achat enregistré : ${i + 2} sur 10`))).toBeVisible();
    }
    await expect(staff.getByText(/1 cadeau disponible/)).toBeVisible();
    await staff.getByRole('button', { name: 'Sélectionner ce cadeau' }).click();
    await staff.getByRole('button', { name: 'Utiliser ce cadeau' }).click();
    await expect(staff.getByText(/Cadeau utilisé\. Aucun tampon/)).toBeVisible();
    await expect(staff.getByText(/Aucun cadeau disponible/)).toBeVisible();
    // Côté client (T12 : nouvelle session = mêmes soldes)
    await page.goto('/connexion');
    await otpLogin(page, email);
    await page.waitForURL(/\/mes-cartes/);
    await page.goto(cardUrl);
    await expect(page.getByText('Utilisé').first()).toBeVisible();
    await expect(page.getByText('Achat validé').first()).toBeVisible();
  });

  for (const [w, h] of [[360, 740], [390, 844], [768, 1024], [1280, 800]] as const) {
    test(`responsive ${w}px : aucun défilement horizontal, cibles tactiles ≥ 44px`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      for (const [name, path] of [['accueil', '/'], ['commerce', '/c/cafe-jasmin'], ['aide', '/aide'], ['pro-connexion', '/pro/connexion']] as const) {
        await page.goto(path);
        await page.waitForLoadState('networkidle');
        expect(await noHScroll(page), `${name} @${w}`).toBe(true);
        const small = await page.evaluate(() => [...document.querySelectorAll('a.btn, button.btn')].filter((e) => (e as HTMLElement).offsetHeight < 44).length);
        expect(small, `cibles < 44px sur ${name} @${w}`).toBe(0);
        if (name === 'accueil' || name === 'commerce') await page.screenshot({ path: join(SHOTS, `${name}-${w}.png`), fullPage: true });
      }
    });
  }
});
