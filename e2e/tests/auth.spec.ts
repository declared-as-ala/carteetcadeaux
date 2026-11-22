import { expect, test } from '@playwright/test';
import { CLIENT_PASSWORD, lastLink, noHScroll, resetLimits, uiLogin, uiRegister } from './helpers';

const email = `auth-${Date.now()}@demo.test`;
const NEW_PASSWORD = 'Nouveau-Mot-De-Passe-2026!';

test.describe.serial('Authentification e-mail + mot de passe', () => {
  test('inscription client depuis la page du commerce, déconnexion, mauvais puis bon mot de passe', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/c/cafe-jasmin');
    await page.getByRole('link', { name: 'Créer ma carte' }).click();
    await expect(page.getByLabel(/Code/)).toHaveCount(0); // plus d'OTP
    await uiRegister(page, email, 'Alix');
    await page.waitForURL(/\/mes-cartes\/.+/);
    expect(await noHScroll(page)).toBe(true);

    await page.goto('/compte');
    await page.getByRole('button', { name: 'Se déconnecter' }).click();
    await page.waitForURL((u) => u.pathname === '/');
    await page.goto('/connexion');
    await uiLogin(page, email, 'Mauvais-mot-de-passe-1');
    await expect(page.locator('.notice[role=alert]')).toContainText(/incorrect/);
    await uiLogin(page, email, CLIENT_PASSWORD);
    await page.waitForURL(/\/mes-cartes$/);
    await expect(page.getByText('Café Jasmin').first()).toBeVisible();
  });

  test('politique de mot de passe : refus clair d’un mot de passe faible', async ({ page }) => {
    await page.goto('/connexion?mode=create');
    await resetLimits();
    await page.getByLabel('Adresse e-mail').fill(`faible-${Date.now()}@demo.test`);
    await page.getByLabel('Mot de passe', { exact: true }).fill('motdepasse123');
    await page.getByRole('button', { name: 'Créer mon compte' }).click();
    await expect(page.locator('.notice[role=alert]')).toContainText(/courant|faible|caractères/i);
  });

  test('mot de passe oublié : réponse neutre, lien à usage unique, nouveau mot de passe, ancien refusé', async ({ page }) => {
    await page.goto('/mot-de-passe-oublie');
    await resetLimits();
    await page.getByLabel('Adresse e-mail').fill(email);
    await page.getByRole('button', { name: 'Recevoir le lien' }).click();
    await expect(page.getByText(/Si un compte existe/)).toBeVisible();
    const link = await lastLink(email);
    await page.goto(link);
    await page.getByLabel('Nouveau mot de passe', { exact: true }).fill(NEW_PASSWORD);
    await page.getByLabel('Confirmez le mot de passe').fill(NEW_PASSWORD);
    await page.getByRole('button', { name: 'Enregistrer le nouveau mot de passe' }).click();
    await expect(page.getByText(/Mot de passe enregistré/)).toBeVisible();

    // le même lien ne fonctionne qu'une fois
    await page.goto(link);
    await page.getByLabel('Nouveau mot de passe', { exact: true }).fill('Encore-Un-Autre-Mot-De-Passe-1');
    await page.getByLabel('Confirmez le mot de passe').fill('Encore-Un-Autre-Mot-De-Passe-1');
    await page.getByRole('button', { name: 'Enregistrer le nouveau mot de passe' }).click();
    await expect(page.locator('.notice[role=alert]')).toContainText(/invalide|expiré/);

    await page.goto('/connexion');
    await uiLogin(page, email, CLIENT_PASSWORD);
    await expect(page.locator('.notice[role=alert]')).toContainText(/incorrect/);
    await uiLogin(page, email, NEW_PASSWORD);
    await page.waitForURL(/\/mes-cartes$/);
  });

  test('changement de mot de passe depuis « Mon compte »', async ({ page }) => {
    await page.goto('/connexion');
    await uiLogin(page, email, NEW_PASSWORD);
    await page.waitForURL(/\/mes-cartes$/);
    await page.goto('/compte');
    await page.getByLabel('Mot de passe actuel').fill('Faux-mot-de-passe-1');
    await page.getByLabel('Nouveau mot de passe', { exact: true }).fill(CLIENT_PASSWORD);
    await page.getByRole('button', { name: 'Changer le mot de passe' }).click();
    await expect(page.locator('.notice[role=alert]')).toContainText(/incorrect/);
    await page.getByLabel('Mot de passe actuel').fill(NEW_PASSWORD);
    await page.getByRole('button', { name: 'Changer le mot de passe' }).click();
    await expect(page.getByText(/Mot de passe modifié/)).toBeVisible();
  });

  test('espaces pro et admin : refus pour un simple client, aucune fuite d’information', async ({ page }) => {
    await page.goto('/pro/connexion');
    await uiLogin(page, email, CLIENT_PASSWORD);
    await expect(page.locator('.notice[role=alert]')).toContainText(/Aucun accès professionnel/);
    await page.goto('/admin/connexion');
    await uiLogin(page, email, CLIENT_PASSWORD);
    await expect(page.locator('.notice[role=alert]')).toContainText(/refusé/);
  });
});
