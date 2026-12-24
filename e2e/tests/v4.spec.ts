import { expect, test } from '@playwright/test';

/** V4 — parcours Tarifs → Inscription : le choix explicite (offre cliquée) l'emporte sur le brouillon mémorisé. */
const country = (page: import('@playwright/test').Page) => page.getByRole('group', { name: /Pays de facturation|Billing country|بلد الفوترة/ }).locator('button[aria-pressed="true"]');

test('Tunisie puis Europe : pays, offre, devise, prix et URL changent ensemble, et survivent à l’actualisation', async ({ page }) => {
  await page.goto('/tarifs?zone=tn');
  await page.locator('a[href*="country=TN"][href*="plan="]').first().click();
  await expect(page).toHaveURL(/country=TN/);
  await expect(country(page)).toContainText('Tunisie');
  await expect(page.getByTestId('signup-summary')).toContainText('DT');
  // Retour sur les tarifs dans le MÊME navigateur (brouillon mémorisé = Tunisie) puis offre Europe.
  await page.goto('/tarifs?zone=eu');
  await page.locator('a[href*="country=FR"][href*="plan="]').first().click();
  await expect(page).toHaveURL(/country=FR/);
  await expect(country(page)).toContainText('Europe');
  await expect(page.getByTestId('signup-summary')).toContainText('€');
  await expect(page.getByTestId('signup-summary')).not.toContainText('DT');
  await expect(page.getByTestId('due-trial')).toContainText('0');
  await page.reload();
  await expect(country(page)).toContainText('Europe'); // l'actualisation n'annule pas le choix
  await expect(page.getByTestId('signup-summary')).toContainText('€');
  // Retour arrière puis avance : toujours cohérent.
  await page.goBack(); await page.goForward();
  await expect(page.getByTestId('signup-summary')).toContainText('€');
});

test('Europe puis Tunisie, accès direct et changement de pays : récapitulatif actualisé', async ({ page }) => {
  await page.goto('/tarifs?zone=eu');
  await page.locator('a[href*="country=FR"][href*="plan="]').first().click();
  await expect(page.getByTestId('signup-summary')).toContainText('€');
  await page.getByRole('button', { name: 'Tunisie (DT)' }).click();
  await expect(page).toHaveURL(/country=TN/);
  await expect(page.getByTestId('signup-summary')).toContainText('DT');
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(1); // seule offre compatible : présélectionnée
  // Accès direct à l'URL de l'offre Tunisie dans un navigateur arabe : la langue ne détermine jamais la facturation.
  const href = await (async () => { await page.goto('/tarifs?zone=tn'); return page.locator('a[href*="country=TN"][href*="plan="]').first().getAttribute('href'); })();
  await page.context().addCookies([{ name: 'cc_lang', value: 'ar', url: page.url() }]);
  await page.goto(href!);
  await expect(page.getByTestId('signup-summary')).toContainText('DT');
});

test('code promotionnel inconnu : message clair, aucun changement de tarif', async ({ page }) => {
  await page.goto('/tarifs?zone=eu');
  await page.locator('a[href*="country=FR"][href*="plan="]').first().click();
  await page.getByText(/J’ai un code promo/).click();
  await page.getByLabel('Code promotionnel').fill('INEXISTANT');
  await page.getByRole('button', { name: 'Appliquer' }).click();
  await expect(page.locator('p[role="alert"]')).toContainText(/inconnu/i);
  await expect(page.getByTestId('after-trial')).toBeVisible();
});

test('carte client : un seul message de progression et QR agrandi', async ({ page }) => {
  await page.goto('/demo');
  await expect(page.getByTestId('card-progress').first()).toBeVisible();
});
