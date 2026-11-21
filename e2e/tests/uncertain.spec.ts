import { expect, test } from '@playwright/test';
import { createCardViaApi, otpLogin } from './helpers';

/**
 * Réponse incertaine : le serveur TRAITE la requête mais la réponse est perdue (coupure réseau).
 * L'interface ne doit jamais afficher « Achat enregistré » sur un doute, doit interroger le statut de la MÊME clé,
 * et ne jamais créer de doublon.
 */
test.describe('Réponse incertaine (statut de la même clé)', () => {
  test('réponse perdue après traitement → « Résultat à vérifier » → confirmation sans doublon', async ({ browser, request }) => {
    const client = await createCardViaApi(request, `unc-${Date.now()}@demo.test`, 'cafe-jasmin', 'Incerta');
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.goto('/pro/connexion');
    await otpLogin(page, 'salarie.jasmin@demo.test');
    await page.waitForURL(/\/pro\/scanner/);
    await page.getByRole('tab', { name: 'Code de secours' }).click();
    await page.getByLabel('Code de secours du client').fill(client.backupCode);
    await page.getByRole('button', { name: 'Rechercher la carte' }).click();
    await expect(page.getByRole('heading', { name: 'Incerta' })).toBeVisible();

    let dropped = 0;
    let key = '';
    await page.route('**/api/v1/pro/cards/*/purchases', async (route) => {
      if (dropped === 0) {
        dropped++;
        key = route.request().headers()['idempotency-key'];
        await route.fetch();          // le serveur traite réellement l'achat…
        await route.abort('failed');  // …mais la réponse n'arrive jamais au navigateur
      } else await route.continue();
    });

    await page.getByLabel(/achat éligible réellement payé/).check();
    await page.getByRole('button', { name: 'Ajouter un achat' }).click();
    // Le statut est interrogé automatiquement : le serveur a bien enregistré → confirmé (jamais avant).
    await expect(page.getByText(/Achat enregistré : 1 sur 10/)).toBeVisible({ timeout: 30000 });
    expect(key.length).toBeGreaterThanOrEqual(8);
    // Aucun doublon côté serveur : l'historique du client ne contient qu'un achat
    await expect(page.getByLabel('1 tampons sur 10').first()).toBeVisible();
    const d = await (await request.get(`/api/v1/me/cards/${client.cardId}`)).json().catch(() => null);
    void d; // (session client non partagée avec ce contexte : la vérification de doublon est faite ci-dessous via le salarié)
    const again = await page.request.get(`/api/v1/pro/cards/${client.cardId}`);
    expect((await again.json()).stampCount).toBe(1);
    await ctx.close();
  });

  test('réponse perdue ET statut injoignable → doute affiché, aucun succès annoncé, renvoi avec la même clé', async ({ browser, request }) => {
    const client = await createCardViaApi(request, `unc2-${Date.now()}@demo.test`, 'cafe-jasmin', 'Doute');
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.goto('/pro/connexion');
    await otpLogin(page, 'salarie.jasmin@demo.test');
    await page.waitForURL(/\/pro\/scanner/);
    await page.getByRole('tab', { name: 'Code de secours' }).click();
    await page.getByLabel('Code de secours du client').fill(client.backupCode);
    await page.getByRole('button', { name: 'Rechercher la carte' }).click();
    await expect(page.getByRole('heading', { name: 'Doute' })).toBeVisible();

    const keys: string[] = [];
    let n = 0;
    await page.route('**/api/v1/pro/cards/*/purchases', async (route) => {
      keys.push(route.request().headers()['idempotency-key']);
      if (n++ === 0) { await route.fetch(); await route.abort('failed'); } else await route.continue();
    });
    await page.route('**/api/v1/pro/actions/*', (route) => route.abort('failed')); // statut injoignable

    await page.getByLabel(/achat éligible réellement payé/).check();
    await page.getByRole('button', { name: 'Ajouter un achat' }).click();
    await expect(page.getByText('Résultat à vérifier')).toBeVisible();
    await expect(page.getByText(/Achat enregistré/)).toHaveCount(0);                 // jamais de faux succès
    await page.screenshot({ path: 'screenshots/scanner-incertain-390.png', fullPage: true });
    await page.unroute('**/api/v1/pro/actions/*');
    await page.getByRole('button', { name: 'Vérifier le résultat' }).click();
    await expect(page.getByText(/Achat enregistré : 1 sur 10/)).toBeVisible();        // le serveur avait bien traité
    expect((await (await page.request.get(`/api/v1/pro/cards/${client.cardId}`)).json()).stampCount).toBe(1);
    expect(new Set(keys).size).toBe(1);
    await ctx.close();
  });
});
