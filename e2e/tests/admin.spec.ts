import { expect, test } from '@playwright/test';
import { join } from 'node:path';
import { PNG_1PX, SHOTS, noHScroll, otpLogin, resetAdminMfa, totp } from './helpers';

const slug = `e2e-${Date.now().toString(36)}`;

test.describe.serial('Dashboard Super Admin', () => {
  test('connexion renforcée : OTP + MFA TOTP (enrôlement)', async ({ page }) => {
    await resetAdminMfa();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/admin/connexion');
    await otpLogin(page, 'admin@demo.test');
    // Première connexion : le secret est affiché pour l'enrôlement ; sinon (déjà enrôlé) on saisit le code du secret connu.
    const secretEl = page.locator('p.select-all');
    await expect(page.getByLabel('Code MFA à 6 chiffres')).toBeVisible();
    if (await secretEl.count()) {
      const secret = (await secretEl.innerText()).trim();
      process.env.E2E_ADMIN_TOTP = secret;
    }
    test.skip(!process.env.E2E_ADMIN_TOTP, 'compte admin déjà enrôlé : fournir E2E_ADMIN_TOTP');
    // un mauvais code est refusé
    await page.getByLabel('Code MFA à 6 chiffres').fill('000000');
    await page.getByRole('button', { name: 'Valider' }).click();
    await expect(page.locator('.notice[role=alert]')).toContainText(/MFA invalide/);
    await page.getByLabel('Code MFA à 6 chiffres').fill(totp(process.env.E2E_ADMIN_TOTP!));
    await page.getByRole('button', { name: 'Valider' }).click();
    await page.waitForURL(/\/admin\/commerces$/);
    await expect(page.getByRole('heading', { name: 'Commerces' })).toBeVisible();
    await page.context().storageState({ path: join(__dirname, '..', '.admin-state.json') });
  });

  test.describe('espace admin connecté', () => {
    test.use({ storageState: join(__dirname, '..', '.admin-state.json') });

    test('liste, création d’un commerce, validations de formulaire', async ({ page }) => {
      test.skip(!process.env.E2E_ADMIN_TOTP, 'MFA non établi');
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto('/admin/commerces');
      await expect(page.getByText('Café Jasmin')).toBeVisible();
      await expect(page.getByText('Boulangerie Blé Doré')).toBeVisible();
      await page.screenshot({ path: join(SHOTS, 'admin-liste-1280.png'), fullPage: true });
      await page.getByRole('button', { name: 'Nouveau commerce' }).click();
      await page.getByLabel('Slug (URL stable)').fill(slug);
      await page.getByLabel('Nom', { exact: true }).fill(`Salon E2E ${slug}`);
      await page.getByLabel('Offre affichée').fill('Dix coupes = une offerte');
      await page.getByLabel('Libellé du cadeau').fill('Une coupe offerte');
      await page.getByLabel('Conditions du programme').fill('Conditions de test du salon E2E.');
      await page.getByLabel('E-mail du gérant (invitation)').fill(`boss-${slug}@demo.test`);
      await page.getByRole('button', { name: 'Créer (en préparation)' }).click();
      await expect(page.getByRole('link', { name: new RegExp(`Salon E2E ${slug}`) })).toBeVisible();
      await expect(page.locator('tr', { hasText: `Salon E2E ${slug}` })).toContainText('En préparation');
      // slug en doublon → erreur claire
      await page.getByRole('button', { name: 'Nouveau commerce' }).click();
      await page.getByLabel('Slug (URL stable)').fill(slug);
      await page.getByLabel('Nom', { exact: true }).fill('Doublon');
      await page.getByLabel('Offre affichée').fill('xxx');
      await page.getByLabel('Libellé du cadeau').fill('cadeau');
      await page.getByLabel('Conditions du programme').fill('conditions');
      await page.getByRole('button', { name: 'Créer (en préparation)' }).click();
      await expect(page.locator('.notice[role=alert]')).toContainText(/déjà utilisé/);
    });

    test('détail : logo (aperçu, refus SVG), états, QR PNG/SVG, affiche A5, audit', async ({ page, request, baseURL }) => {
      test.skip(!process.env.E2E_ADMIN_TOTP, 'MFA non établi');
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto('/admin/commerces');
      await page.getByRole('link', { name: new RegExp(`Salon E2E ${slug}`) }).click();
      await expect(page.getByRole('heading', { name: `Salon E2E ${slug}` })).toBeVisible({ timeout: 30000 });
      await expect(page.locator('#etat')).toContainText('Paramétrage et tests');

      // Logo : SVG refusé côté interface ; PNG → aperçu → téléversement
      await page.getByLabel(/Nouveau logo/).setInputFiles({ name: 'x.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') });
      await expect(page.locator('.notice[role=alert]')).toContainText(/Format refusé/);
      await page.getByLabel(/Nouveau logo/).setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: PNG_1PX });
      await expect(page.getByAltText('Aperçu du nouveau logo')).toBeVisible();
      await page.getByRole('button', { name: 'Téléverser ce logo' }).click();
      await expect(page.getByText('Logo mis à jour.')).toBeVisible();
      await expect(page.getByAltText(`Logo de Salon E2E ${slug}`)).toBeVisible();
      expect(await noHScroll(page)).toBe(true);
      await page.screenshot({ path: join(SHOTS, 'admin-detail-390.png'), fullPage: true });
      // Le logo est servi publiquement, inerte
      const logo = await request.get(`${baseURL}/api/v1/public/merchants/${slug}/logo`);
      expect(logo.status()).toBe(200);
      expect(logo.headers()['x-content-type-options']).toBe('nosniff');

      // États : préparation → actif → suspendu ; page publique cohérente
      await page.getByRole('button', { name: /Activer/ }).click();
      await expect(page.locator('#etat')).toContainText('Inscriptions, achats et utilisation');
      await page.getByRole('button', { name: 'Suspendre' }).click();
      await expect(page.locator('#etat')).toContainText('Consultation et support');
      await expect(page.getByText(/aucune écriture/i)).toBeVisible();
      const pub = await (await request.get(`${baseURL}/api/v1/public/merchants/${slug}`)).json();
      expect(pub).toMatchObject({ status: 'SUSPENDED', joinOpen: false });

      // QR & affiche via les liens de l'interface (session admin)
      for (const [name, type] of [['QR (PNG)', 'image/png'], ['QR (SVG)', 'image/svg+xml'], ['Affiche A5 (SVG)', 'image/svg+xml']] as const) {
        const href = await page.getByRole('link', { name }).getAttribute('href');
        const r = await page.request.get(`${baseURL}${href}`);
        expect(r.status(), name).toBe(200);
        expect(r.headers()['content-type']).toContain(type);
      }
      await expect(page.getByText(`/c/${slug}`).first()).toBeVisible();
      // Audit des interventions
      await expect(page.getByText('merchant.status_changed').first()).toBeVisible();
      await expect(page.getByText('merchant.logo_uploaded')).toBeVisible();
    });

    test('responsive admin : 360/768/1280 sans défilement horizontal', async ({ page }) => {
      test.skip(!process.env.E2E_ADMIN_TOTP, 'MFA non établi');
      for (const w of [360, 768, 1280]) {
        await page.setViewportSize({ width: w, height: 900 });
        await page.goto('/admin/commerces'); await page.waitForLoadState('networkidle');
        expect(await noHScroll(page), `admin@${w}`).toBe(true);
        const small = await page.evaluate(() => [...document.querySelectorAll('a.btn, button.btn')].filter((e) => (e as HTMLElement).offsetHeight < 44).length);
        expect(small).toBe(0);
      }
    });
  });
});
