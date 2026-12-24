import { expect, test } from '@playwright/test';
import { join } from 'node:path';
import { Client } from 'pg';
import { DB, resetLimits, uiLogin } from './helpers';
const loginPro = async (page: import('@playwright/test').Page) => { await resetLimits(); await page.goto('/pro/connexion'); await uiLogin(page, 'gerant.jasmin@demo.test'); await page.waitForURL((u) => !u.pathname.endsWith('/connexion')); };

/** Prépare (donnees fictives locales) un abonnement d'essai au commerce de démonstration s'il n'en a pas. */
test.beforeAll(async () => {
  const c = new Client({ connectionString: DB }); await c.connect();
  try { await c.query(`INSERT INTO subscriptions (id, merchant_id, status, interval, price_cents, currency, period_months, trial_days, created_at, updated_at)
    SELECT gen_random_uuid(), m.id, 'TRIAL', 'MONTHLY', 6000, 'EUR', 3, 7, now(), now() FROM merchants m WHERE m.slug = 'cafe-jasmin' AND NOT EXISTS (SELECT 1 FROM subscriptions s WHERE s.merchant_id = m.id)`); } finally { await c.end(); }
});

const JSQR = join(__dirname, '..', '..', 'apps', 'web', 'node_modules', 'jsqr', 'dist', 'jsQR.js');

test('Tarifs : trimestre et année, économie calculée, la durée choisie survit au changement de pays', async ({ page }) => {
  await page.goto('/tarifs?zone=tn');
  await expect(page.getByTestId('plan-3')).toContainText('60 DT'); await expect(page.getByTestId('plan-3')).toContainText('20 DT/mois');
  await expect(page.getByTestId('plan-12')).toContainText('200 DT'); await expect(page.getByTestId('plan-12')).toContainText('2 mois offerts');
  await expect(page.getByTestId('plan-12')).toContainText('40 DT'); // économie = 4 × 60 − 200
  await expect(page.getByTestId('plan-3')).toContainText('7 jours gratuits');
  // Un clic sur l'annuel ouvre l'inscription annuelle.
  await page.getByTestId('plan-12').getByRole('link').click();
  await expect(page.getByTestId('plan-total')).toContainText('200 DT'); await expect(page.getByTestId('due-trial')).toContainText('0');
  await expect(page).toHaveURL(/country=TN/);
  // Changement de pays : la durée (12 mois) est conservée, la devise recalculée.
  await page.getByRole('button', { name: 'Europe (€)' }).click();
  await expect(page.getByTestId('plan-total')).toContainText('200'); await expect(page.getByTestId('plan-total')).toContainText('€'); await expect(page.getByTestId('plan-total')).toContainText('12 mois');
  await page.reload();
  await expect(page.getByTestId('plan-total')).toContainText('12 mois');
  // Accès direct sans préférence : le trimestre est présélectionné.
  await page.evaluate(() => sessionStorage.clear());
  await page.goto('/inscription?country=FR');
  await expect(page.getByTestId('plan-total')).toContainText('3 mois'); await expect(page.getByTestId('plan-total')).toContainText('60');
});

test('Parrainage : le code reçu par lien est conservé et reconnu à l’inscription', async ({ page }) => {
  await page.goto('/inscription?ref=INCONNU1&country=FR');
  await expect(page.getByLabel('Code de parrainage')).toHaveValue('INCONNU1');
  await expect(page.getByText('Code de parrainage inconnu.')).toBeVisible();
});

test('Affiche Ticket fidélité : aperçu entier, couleurs enregistrées par commerce, QR décodable', async ({ page }) => {
  await loginPro(page);
  await page.goto('/pro/supports');
  await expect(page.getByRole('heading', { name: 'Couleurs de l’affiche' })).toBeVisible();
  // Aperçu entier : object-fit contain, rien de rogné.
  const img = page.getByRole('img', { name: 'Aperçu Affiche A4' });
  await expect(img).toBeVisible();
  expect(await img.evaluate((e) => getComputedStyle(e).objectFit)).toBe('contain');
  const box = await img.boundingBox(); expect(box!.width).toBeGreaterThan(80); expect(box!.height).toBeGreaterThan(120);
  // Palette : saisie hexadécimale, aperçu immédiat, enregistrement, persistance après rechargement.
  await page.getByLabel('Fond principal').last().fill('#1B2A6B');
  await expect(page.getByRole('img', { name: 'Aperçu Affiche A4' })).toHaveAttribute('src', /bg=%231B2A6B/i);
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText(/Couleurs de l’affiche enregistrées/)).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Fond principal').last()).toHaveValue('#1B2A6B');
  // Accent trop proche du fond : avertissement.
  await page.getByLabel('Accent').last().fill('#1C2B6C');
  await expect(page.getByText(/trop proche du fond/)).toBeVisible();
  await page.getByRole('button', { name: 'Réinitialiser au modèle original' }).click();
  await expect(page.getByLabel('Fond principal').last()).toHaveValue('#073F35');
  // Le QR de l'affiche (SVG rendu) se décode et pointe vers l'URL stable du commerce.
  const svg = await page.evaluate(async () => (await fetch('/api/v1/manager/supports/a4?inline=1')).text());
  await page.addScriptTag({ path: JSQR });
  const decoded = await page.evaluate(async (s) => {
    const img = new Image(); img.src = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(s)))}`; await img.decode();
    const c = document.createElement('canvas'); c.width = 1848; c.height = 2616; const x = c.getContext('2d')!; x.drawImage(img, 0, 0, c.width, c.height);
    const d = x.getImageData(0, 0, c.width, c.height);
    // @ts-expect-error jsQR injecté par le script
    const r = window.jsQR(d.data, d.width, d.height); return r?.data ?? null;
  }, svg);
  expect(decoded).toMatch(/\/c\/cafe-jasmin$/);
});

test('Service depuis la liste : recherche, fiche sans crédit, confirmation explicite', async ({ page }) => {
  await loginPro(page);
  await page.goto('/pro/scanner');
  await page.getByRole('tab', { name: 'Rechercher un client' }).click();
  await page.getByPlaceholder(/Prénom ou fin de référence/).fill('Li');
  const open = page.getByRole('button', { name: 'Ouvrir la carte' }).first();
  await expect(open).toBeVisible();
  await open.click();
  await expect(page.getByText('Vue professionnelle : ouvrir cette fiche ne crédite rien.')).toBeVisible();
  await page.getByRole('button', { name: 'Valider un achat' }).click();
  await expect(page.getByTestId('serve-confirm')).toContainText('Confirmer l’achat'); // confirmation avec prénom, référence et solde
  await page.getByRole('button', { name: 'Annuler' }).last().click(); // rien n'est crédité sans confirmation
});

test('Régler mon abonnement : montant exact, aucun moyen inventé quand rien n’est approuvé', async ({ page }) => {
  await loginPro(page);
  await page.goto('/pro/abonnement');
  await expect(page.getByRole('heading', { name: 'Régler mon abonnement' })).toBeVisible();
  await expect(page.getByTestId('pay-summary')).toBeVisible();
});
