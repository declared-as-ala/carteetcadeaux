import { Browser, BrowserContext, Page, expect, test } from '@playwright/test';
import { join } from 'node:path';

import { CLIENT_PASSWORD, SHOTS, noHScroll, uiLogin, uiRegister } from './helpers';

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
    await expect(page.getByRole('heading', { name: 'Café Jasmin', level: 1 })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Créer ma carte' })).toBeVisible();
    expect(await noHScroll(page)).toBe(true);
    await page.screenshot({ path: join(SHOTS, 'commerce-360.png'), fullPage: true });
    await page.getByRole('link', { name: 'Créer ma carte' }).click();
    await expect(page.getByText(/notice de confidentialité/i).first()).toBeVisible();
    await uiRegister(page, email, 'Camille');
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
    await uiLogin(staff, 'salarie1.jasmin@demo.test');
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
    await expect(staff.getByLabel('1 tampons sur 10').first()).toBeVisible();
  });

  test('T13 hors connexion : aucune validation annoncée', async () => {
    const again = staff.getByRole('button', { name: 'Ajouter un autre achat sur cette carte' });
    if (await again.count()) await again.click();
    await staff.getByLabel(/achat éligible réellement payé/).check();
    await staffCtx.setOffline(true);
    await expect(staff.getByText(/Hors connexion/)).toBeVisible();
    await expect(staff.getByRole('button', { name: 'Ajouter un achat' })).toBeDisabled();
    await staffCtx.setOffline(false);
    await expect(staff.getByRole('button', { name: 'Ajouter un achat' })).toBeEnabled();
  });

  test('10 achats puis cadeau utilisé une seule fois ; la carte du client se met à jour', async ({ page }) => {
    for (let i = 0; i < 9; i++) {
      const again = staff.getByRole('button', { name: 'Ajouter un autre achat sur cette carte' });
      if (await again.count()) await again.click();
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
    await uiLogin(page, email, CLIENT_PASSWORD);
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
