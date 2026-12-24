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

test('Tarifs : moyens de paiement acceptés (information seule), filtres Tous / Tunisie / Europe, WhatsApp avec message décodé', async ({ page, baseURL }) => {
  const names = ['D17', 'Virement bancaire', 'Versement bancaire', 'Mandat postal'];
  await page.goto('/tarifs');
  await expect(page.getByTestId('pay-group-tn')).toBeVisible(); await expect(page.getByTestId('pay-group-eu')).toBeVisible(); // deux groupes séparés sous « Tous »
  for (const n of names) await expect(page.getByTestId('pay-group-tn').getByText(n, { exact: true })).toBeVisible();
  await expect(page.getByTestId('pay-group-eu').getByText('PayPal', { exact: true })).toBeVisible(); await expect(page.getByTestId('pay-group-eu').getByText('Virement bancaire', { exact: true })).toBeVisible();
  // Libellés non cliquables, aucun formulaire, aucun lien PayPal, aucune coordonnée.
  expect(await page.getByTestId('pay-methods').locator('li a, li button, form, input').count()).toBe(0);
  expect(await page.locator('a[href*="paypal"]').count()).toBe(0);
  const html = await page.getByTestId('pay-methods').innerText(); expect(html).not.toMatch(/IBAN|RIB|@/);
  await expect(page.getByTestId('pay-text')).toHaveText('Pour régler votre abonnement ou le renouveler, contactez-nous sur WhatsApp. Nous vous indiquerons la marche à suivre selon votre pays. Aucun paiement ne s’effectue sur le site.');
  await expect(page.getByTestId('pay-number')).toHaveText('+216 53 506 014');
  const link = new URL((await page.getByTestId('pay-whatsapp').getAttribute('href'))!);
  expect(link.origin + link.pathname).toBe('https://wa.me/21653506014');
  expect(link.searchParams.get('text')).toBe('Bonjour, je souhaite régler mon abonnement Carte et Cadeaux. Pouvez-vous m’indiquer la marche à suivre ?');
  await expect(page.getByTestId('pay-whatsapp')).toHaveText('Contacter l’équipe sur WhatsApp');
  // Filtres : un seul groupe à la fois.
  await page.goto('/tarifs?zone=tn'); await expect(page.getByTestId('pay-group-tn')).toBeVisible(); await expect(page.getByTestId('pay-group-eu')).toHaveCount(0);
  await page.goto('/tarifs?zone=eu'); await expect(page.getByTestId('pay-group-eu')).toBeVisible(); await expect(page.getByTestId('pay-group-tn')).toHaveCount(0);
  // Les trois langues : texte et message décodés.
  for (const [lang, text, opening] of [['en', 'No payment is made on the website.', 'Hello, I would like to pay'], ['ar', 'لا يتم أي دفع على الموقع.', 'مرحبًا، أودّ تسديد']] as const) {
    await page.context().addCookies([{ name: 'cc_lang', value: lang, url: baseURL! }]);
    await page.goto('/tarifs');
    await expect(page.getByTestId('pay-text')).toContainText(text);
    expect(new URL((await page.getByTestId('pay-whatsapp').getAttribute('href'))!).searchParams.get('text')).toContain(opening);
  }
  await page.context().clearCookies();
});

test('Espace pro > Abonnement : plus de bloc de règlement, uniquement le contact WhatsApp ; un clic ne change aucune donnée', async ({ page }) => {
  await loginPro(page);
  await page.goto('/pro/abonnement');
  await expect(page.getByRole('heading', { name: 'Régler ou renouveler mon abonnement' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Régler mon abonnement' })).toHaveCount(0);
  await expect(page.getByText('Aucun moyen de règlement n’est encore disponible')).toHaveCount(0);
  await expect(page.getByTestId('renew-text')).toContainText('Aucun paiement ne s’effectue sur le site');
  expect(await page.locator('input[type="file"], [data-testid="pay-summary"], [data-testid="pay-instructions"]').count()).toBe(0);
  const wa = page.getByTestId('pay-whatsapp');
  const link = new URL((await wa.getAttribute('href'))!);
  expect(link.origin + link.pathname).toBe('https://wa.me/21653506014');
  expect(link.searchParams.get('text')).toMatch(/^Bonjour, je souhaite régler mon abonnement Carte et Cadeaux/);
  await expect(page.getByRole('link', { name: /Comparer les durées/ })).toHaveAttribute('href', '/tarifs');
  // Les anciens parcours en ligne sont fermés (410) y compris par appel direct.
  const r = await page.evaluate(async () => (await fetch('/api/v1/manager/payment-options', { headers: { 'X-Space': 'pro' } })).status);
  expect(r).toBe(410);
});

test('Super Admin : enregistrement manuel d’un règlement reçu hors site, échéance affichée, sans justificatif', async ({ page }) => {
  await resetLimits(); await page.goto('/admin/connexion'); await uiLogin(page, 'admin@demo.test', process.env.E2E_ADMIN_PASSWORD!);
  await page.waitForURL((u) => !u.pathname.endsWith('/connexion'));
  await page.goto('/admin/paiements');
  await expect(page.getByRole('tab', { name: 'Enregistrer un règlement reçu' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Moyens de règlement' })).toHaveCount(0); // réglages techniques retirés
  await page.getByLabel('Rechercher un commerce').fill('Jasmin');
  await page.getByRole('button', { name: /Café Jasmin/ }).first().click();
  await expect(page.getByTestId('manual-payment')).toBeVisible();
  await expect(page.getByTestId('due-period')).toContainText('n°');
  expect(await page.locator('input[type="file"]').count()).toBe(0);
});
