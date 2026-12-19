import { expect, test } from '@playwright/test';
import { join } from 'node:path';
import { ADMIN_PASSWORD, PNG_1PX, SHOTS, noHScroll, prepareAdmin, uiLogin } from './helpers';

const slug = `e2e-${Date.now().toString(36)}`;

test.describe.serial('Dashboard Super Admin', () => {
  test('connexion e-mail + mot de passe (sans OTP ni MFA) ; mauvais mot de passe refusé', async ({ page }) => {
    await prepareAdmin();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/admin/connexion');
    await expect(page.getByLabel(/Code MFA|code à 6 chiffres/i)).toHaveCount(0);
    await uiLogin(page, 'admin@demo.test', 'Mauvais-mot-de-passe-1');
    await expect(page.locator('.notice[role=alert]')).toContainText(/incorrect/);
    await uiLogin(page, 'admin@demo.test', ADMIN_PASSWORD());
    await page.waitForURL(/\/admin\/tableau-de-bord$/);
    await expect(page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible();
    await page.goto('/admin/commerces');
    await expect(page.getByRole('heading', { name: 'Commerces' })).toBeVisible();
    await page.context().storageState({ path: join(__dirname, '..', '.admin-state.json') });
  });

  test.describe('espace admin connecté', () => {
    test.use({ storageState: join(__dirname, '..', '.admin-state.json') });

    test('liste, création d’un commerce (invitation), validations de formulaire', async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto('/admin/commerces');
      await expect(page.getByText('Café Jasmin').first()).toBeVisible();
      await expect(page.getByText('Boulangerie Blé Doré').first()).toBeVisible();
      await page.screenshot({ path: join(SHOTS, 'admin-liste-1280.png'), fullPage: true });
      const fill = async (name: string) => {
        await page.getByRole('button', { name: 'Nouveau commerce' }).click();
        await page.getByLabel('Nom du commerce').fill(name);
        await page.getByLabel('Adresse de la page (slug)').fill(slug);
        await page.getByLabel('Offre affichée').fill('Dix coupes = une offerte');
        await page.getByLabel('Libellé du cadeau').fill('Une coupe offerte');
        await page.getByLabel('Conditions du programme').fill('Conditions de test du salon E2E.');
      };
      await fill(`Salon E2E ${slug}`);
      await page.getByRole('radio', { name: 'Envoyer une invitation par e-mail' }).check();
      await page.getByLabel('E-mail du gérant').fill(`boss-${slug}@demo.test`);
      await page.getByRole('button', { name: 'Créer le commerce' }).click();
      await expect(page.getByText(/Commerce créé/)).toBeVisible();
      await expect(page.getByRole('link', { name: new RegExp(`Salon E2E ${slug}`) })).toBeVisible();
      await expect(page.locator('tr', { hasText: `Salon E2E ${slug}` })).toContainText('En préparation');
      // slug en doublon : signalé avant l'envoi, puis refusé par le serveur
      await fill('Doublon');
      await expect(page.getByText('Déjà utilisé')).toBeVisible();
      await page.getByRole('radio', { name: 'Plus tard' }).check();
      await page.getByRole('button', { name: 'Créer le commerce' }).click();
      await expect(page.locator('.notice[role=alert]')).toContainText(/disponible|déjà utilisé/);
    });

    test('détail : logo (refus SVG), états, QR PNG/SVG, historique', async ({ page, request, baseURL }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto('/admin/commerces');
      await page.getByRole('link', { name: new RegExp(`Salon E2E ${slug}`) }).first().click();
      await expect(page.getByRole('heading', { name: `Salon E2E ${slug}` })).toBeVisible({ timeout: 30000 });
      await expect(page.getByText('Paramétrage et tests')).toBeVisible();

      await page.getByRole('tab', { name: 'Fiche & programme' }).click();
      await page.getByLabel('Changer le logo').setInputFiles({ name: 'x.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') });
      await expect(page.locator('.notice[role=alert]')).toContainText(/Format refusé/);
      await page.getByLabel('Changer le logo').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: PNG_1PX });
      await expect(page.getByText('Logo mis à jour.')).toBeVisible();
      await expect(page.getByAltText(`Logo de Salon E2E ${slug}`)).toBeVisible();
      expect(await noHScroll(page)).toBe(true);
      await page.screenshot({ path: join(SHOTS, 'admin-detail-390.png'), fullPage: true });
      const logo = await request.get(`${baseURL}/api/v1/public/merchants/${slug}/logo`);
      expect(logo.status()).toBe(200);
      expect(logo.headers()['x-content-type-options']).toBe('nosniff');

      await page.getByRole('tab', { name: 'Aperçu' }).click();
      await page.getByRole('button', { name: /Activer/ }).click();
      await expect(page.getByText('Inscriptions, achats et utilisation')).toBeVisible();
      await page.getByRole('button', { name: 'Suspendre' }).click();
      await expect(page.getByText(/Consultation uniquement ; aucune écriture/)).toBeVisible();
      const pub = await (await request.get(`${baseURL}/api/v1/public/merchants/${slug}`)).json();
      expect(pub).toMatchObject({ status: 'SUSPENDED', joinOpen: false });

      await page.getByRole('tab', { name: 'QR & supports' }).click();
      for (const [name, type] of [['QR (PNG)', 'image/png'], ['QR (SVG)', 'image/svg+xml'], ['Affiche A5 (SVG)', 'image/svg+xml']] as const) {
        const href = await page.getByRole('link', { name }).getAttribute('href');
        const r = await page.request.get(`${baseURL}${href}`);
        expect(r.status(), name).toBe(200);
        expect(r.headers()['content-type']).toContain(type);
      }
      await expect(page.getByText(`/c/${slug}`).first()).toBeVisible();
      await page.getByRole('tab', { name: 'Historique' }).click();
      await expect(page.getByText('merchant.status_changed').first()).toBeVisible();
      await expect(page.getByText('merchant.logo_uploaded')).toBeVisible();
    });

    test('responsive admin : 360/768/1280 sans défilement horizontal', async ({ page }) => {
      for (const w of [360, 768, 1280]) {
        await page.setViewportSize({ width: w, height: 900 });
        for (const p of ['/admin/tableau-de-bord', '/admin/commerces', '/admin/abonnements', '/admin/support']) {
          await page.goto(p); await page.waitForLoadState('networkidle');
          expect(await noHScroll(page), `${p}@${w}`).toBe(true);
          const small = await page.evaluate(() => [...document.querySelectorAll('a.btn, button.btn')].filter((e) => (e as HTMLElement).offsetHeight > 0 && (e as HTMLElement).offsetHeight < 44).length);
          expect(small, `${p}@${w}`).toBe(0);
        }
      }
    });
  });
});
