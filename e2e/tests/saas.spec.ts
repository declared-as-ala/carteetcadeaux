import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';
import { ADMIN_PASSWORD, CLIENT_PASSWORD, DB, SHOTS, apiLogin, buyViaApi, createCardViaApi, noHScroll, prepareAdmin, resetLimits, uiLogin } from './helpers';

/** Parcours de la version SaaS (2026-12) : bugs corriges, roles, nouveaux ecrans, langues. Captures dans screenshots/v2. */
const V2 = join(SHOTS, 'v2');
mkdirSync(V2, { recursive: true });
const shot = (page: import('@playwright/test').Page, name: string) => page.screenshot({ path: join(V2, `${name}.png`), fullPage: true });
const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
async function sql(q: string, args: unknown[] = []) { const c = new Client({ connectionString: DB }); await c.connect(); try { return (await c.query(q, args)).rows; } finally { await c.end(); } }

test.describe('Site public et langues', () => {
  test('accueil FR puis AR (RTL), sans défilement horizontal sur mobile', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Fidélisez');
    expect(await noHScroll(page)).toBe(true);
    await shot(page, 'home-mobile-fr');
    await page.context().addCookies([{ name: 'cc_lang', value: 'ar', url: 'http://localhost:3000' }]);
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('حافظ');
    expect(await noHScroll(page)).toBe(true);
    await shot(page, 'home-mobile-ar');
    await page.context().clearCookies();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/'); await shot(page, 'home-desktop-fr');
  });

  test('tarifs, secteurs, FAQ, contact, SEO', async ({ page, request }) => {
    for (const [p, h] of [['/tarifs', 'Tarifs'], ['/secteurs', 'Une carte'], ['/secteurs/boulangeries', 'boulangerie'], ['/faq', 'Questions'], ['/contact', 'Contactez']] as const) {
      await page.goto(p); await expect(page.getByRole('heading', { level: 1 })).toContainText(h);
      await shot(page, `public${p.replace(/\//g, '-')}`);
    }
    const sm = await (await request.get('/sitemap.xml')).text();
    expect(sm).toContain('/secteurs/cafes'); expect(sm).not.toContain('/admin');
    expect(await (await request.get('/robots.txt')).text()).toContain('Disallow: /admin');
    const r = await request.get('/pro/connexion'); expect(r.headers()['x-robots-tag']).toContain('noindex');
  });

  test('démonstration interactive : le cadeau apparaît au seuil, puis s’utilise une fois', async ({ page }) => {
    await page.goto('/demo');
    for (let i = 0; i < 10; i++) await page.getByRole('button', { name: /Valider un achat/ }).click();
    await expect(page.getByRole('button', { name: 'Utiliser le cadeau' })).toBeEnabled();
    await shot(page, 'demo-reward');
    await page.getByRole('button', { name: 'Utiliser le cadeau' }).click();
    await expect(page.getByRole('button', { name: 'Utiliser le cadeau' })).toBeDisabled();
  });
});

test.describe('Super Admin', () => {
  test('nouveau commerce : le focus reste dans le champ saisi (bug du slug), slug généré, accès gérant créé', async ({ page }) => {
    await prepareAdmin();
    await page.goto('/admin/connexion'); await uiLogin(page, 'admin@demo.test', ADMIN_PASSWORD());
    await expect(page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible();
    await shot(page, 'admin-dashboard');
    await page.goto('/admin/commerces');
    await page.getByRole('button', { name: 'Nouveau commerce' }).click();
    const name = page.getByLabel('Nom du commerce');
    await name.click();
    const id = uniq();
    await name.pressSequentially(`Café Test ${id}`, { delay: 15 });
    await expect(name).toBeFocused();                                      // le curseur ne saute plus dans le slug
    await expect(name).toHaveValue(`Café Test ${id}`);
    const slug = page.getByLabel('Adresse de la page (slug)');
    await expect(slug).toHaveValue(`cafe-test-${id}`);
    await expect(page.getByText('Disponible')).toBeVisible();
    await page.getByLabel('Offre affichée').fill('Dix cafés = un offert');
    await expect(page.getByLabel('Offre affichée')).toBeFocused();
    await page.getByLabel('Libellé du cadeau').fill('Un café');
    await page.getByLabel('Conditions du programme').fill('Un tampon par café payé.');
    await page.getByLabel('Prénom').fill('Gérant'); await page.getByLabel('Nom', { exact: true }).fill('Test');
    await page.getByLabel('Adresse e-mail').fill(`gerant-${id}@e2e.test`);
    await page.getByRole('button', { name: 'Générer un mot de passe sécurisé' }).click();
    const tmp = await page.getByRole('textbox', { name: 'Mot de passe temporaire' }).inputValue();
    expect(tmp.length).toBe(16);
    await shot(page, 'admin-new-merchant');
    await page.getByRole('button', { name: 'Créer le commerce' }).click();
    await expect(page.getByText(/Commerce créé/)).toBeVisible();
    // Le gerant se connecte avec le mot de passe temporaire : changement impose.
    await page.context().clearCookies();
    await page.goto('/pro/connexion'); await uiLogin(page, `gerant-${id}@e2e.test`, tmp);
    await expect(page.getByRole('heading', { name: 'Choisissez votre mot de passe' })).toBeVisible();
    await page.getByLabel('Mot de passe temporaire').fill(tmp);
    await page.getByLabel('Nouveau mot de passe', { exact: true }).fill('Gerant-E2E-Passw0rd!');
    await page.getByLabel('Confirmez le nouveau mot de passe').fill('Gerant-E2E-Passw0rd!');
    await page.getByRole('button', { name: 'Enregistrer et continuer' }).click();
    await expect(page.getByRole('link', { name: /Tableau/ }).first()).toBeVisible();
  });

  test('fiche commerce : onglets, abonnement avec paiement manuel, supports', async ({ page }) => {
    await prepareAdmin();
    await page.goto('/admin/connexion'); await uiLogin(page, 'admin@demo.test', ADMIN_PASSWORD());
    await page.waitForURL(/tableau-de-bord/);
    await page.goto('/admin/commerces'); await page.getByRole('link', { name: /Café Jasmin/ }).first().click();
    await expect(page.getByRole('tab', { name: 'Abonnement' })).toBeVisible();
    await shot(page, 'admin-merchant-overview');
    for (const t of ['Accès', 'Abonnement', 'QR & supports', 'Carte']) { await page.getByRole('tab', { name: t }).click(); await page.waitForTimeout(600); await shot(page, `admin-merchant-${t.replace(/\W+/g, '-').toLowerCase()}`); }
    await page.goto('/admin/abonnements'); await shot(page, 'admin-subscriptions');
    await page.goto('/admin/parametres'); await expect(page.getByRole('heading', { name: 'Envoi d’e-mails' })).toBeVisible(); await shot(page, 'admin-settings');
    await page.goto('/admin/audit'); await shot(page, 'admin-audit');
  });
});

test.describe('Commerçant et client', () => {
  test('gérant : design publié visible par le client ; marketing ; statistiques', async ({ page, request, browser }) => {
    const cemail = `design-${uniq()}@e2e.test`;
    const card = await createCardViaApi(request, cemail, 'cafe-jasmin', 'Lina');
    const s = await apiLogin(request, 'salarie1.jasmin@demo.test', 'pro');
    await buyViaApi(request, s, card.cardId, 2);
    await page.goto('/pro/connexion'); await uiLogin(page, 'gerant.jasmin@demo.test');
    await page.waitForURL(/\/pro\//); await page.waitForURL((u) => !u.pathname.endsWith('/connexion'));
    await page.goto('/pro/carte');
    const title = `Carte VIP ${uniq()}`;
    await page.getByLabel('Titre de la carte').fill(title);
    await page.getByLabel('Forme des tampons').selectOption('hexagon');
    await shot(page, 'pro-card-editor');
    await page.getByRole('button', { name: 'Publier' }).click();
    await expect(page.getByText(/Design publié/)).toBeVisible();
    await page.goto('/pro/statistiques'); await expect(page.getByText('Taux de retour')).toBeVisible(); await shot(page, 'pro-stats');
    await page.goto('/pro/marketing'); await shot(page, 'pro-marketing');
    await page.goto('/pro/supports'); await page.waitForTimeout(1500); await shot(page, 'pro-supports');
    await page.goto('/pro/scanner'); await shot(page, 'pro-scanner');
    // Le client voit le nouveau design ; ses tampons sont intacts.
    const cctx = await browser.newContext();
    const cp = await cctx.newPage();
    await cp.goto('http://localhost:3000/connexion'); await uiLogin(cp, cemail, CLIENT_PASSWORD); await cp.waitForURL(/\/mes-cartes/);
    await cp.goto(`http://localhost:3000/mes-cartes/${card.cardId}`);
    await expect(cp.getByText(title.toUpperCase(), { exact: false }).or(cp.getByText(title))).toBeVisible();
    await expect(cp.getByLabel(/2 tampons sur 10/)).toBeVisible();
    await cp.setViewportSize({ width: 390, height: 844 }); await cp.screenshot({ path: join(V2, 'client-card-mobile.png'), fullPage: true });
    await cctx.close();
  });

  test('client déjà connecté : ajout direct d’une carte d’un autre commerce, sans doublon', async ({ page, request }) => {
    const email = `multi-${uniq()}@e2e.test`;
    await createCardViaApi(request, email, 'cafe-jasmin', 'Sami');
    await page.goto('/connexion'); await uiLogin(page, email, CLIENT_PASSWORD);
    await page.waitForURL(/\/mes-cartes/);
    await page.goto('/c/boulangerie-ble-dore');
    await expect(page.getByText(/ajoutée à votre compte/)).toBeVisible();
    await page.getByLabel(/J’accepte de recevoir les offres/).check();
    await page.getByRole('button', { name: 'Ajouter cette carte' }).click();
    await expect(page).toHaveURL(/\/mes-cartes\//);
    await page.goto('/c/boulangerie-ble-dore'); await page.getByRole('button', { name: 'Ajouter cette carte' }).click();
    await expect(page).toHaveURL(/\/mes-cartes\//);
    const n = await sql('SELECT count(*)::int AS n FROM loyalty_cards c JOIN users u ON u.id = c.user_id WHERE u.normalized_email = $1', [email]);
    expect(n[0].n).toBe(2);
    await page.goto('/mes-cartes'); await shot(page, 'client-cards');
    await page.goto('/compte'); await expect(page.getByRole('link', { name: /Exporter mes données/ })).toBeVisible();
  });

  test('inscription autonome d’un commerce jusqu’au parcours de démarrage', async ({ page }) => {
    await resetLimits();
    await page.goto('/inscription');
    if (await page.getByText(/Démarrer l’essai sans choisir/).isVisible().catch(() => false)) await page.getByRole('button', { name: 'Continuer' }).click();
    const id = uniq();
    await page.getByLabel('Prénom').fill('Nora'); await page.getByLabel('Nom', { exact: true }).fill('Test');
    await page.getByLabel(/Adresse e-mail professionnelle/).fill(`nora-${id}@e2e.test`);
    await page.getByLabel('Mot de passe', { exact: true }).fill('Nora-E2E-Passw0rd!');
    await page.getByRole('button', { name: 'Continuer' }).click();
    await page.getByLabel('Nom du commerce').fill(`Salon Nora ${id}`);
    await page.getByLabel(/J’accepte les conditions/).check();
    await shot(page, 'signup');
    await page.getByRole('button', { name: 'Créer mon espace' }).click();
    await expect(page).toHaveURL(/\/pro\/demarrage/);
    await expect(page.getByRole('heading', { name: 'Mise en place' })).toBeVisible();
    await shot(page, 'pro-onboarding');
  });
});
