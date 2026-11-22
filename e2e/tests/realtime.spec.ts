import { expect, test } from '@playwright/test';
import { join } from 'node:path';
import { CLIENT_PASSWORD, SHOTS, apiLogin, buyViaApi, createCardViaApi, uiLogin } from './helpers';

/**
 * Parcours temps réel de bout en bout, dans de vrais navigateurs :
 * l'employé valide un achat sur le scanner ; la carte du client (ouverte sur un autre « téléphone ») et le tableau de bord
 * du gérant se mettent à jour SANS rechargement. Les événements ne sont jamais une preuve : l'état affiché vient du serveur.
 */
test.describe('Temps réel (Socket.IO)', () => {
  test('achat → carte du client, scanner et tableau de bord du gérant se mettent à jour en direct ; 10e achat = cadeau en direct', async ({ browser, request }) => {
    const email = `live-${Date.now()}@demo.test`;
    const card = await createCardViaApi(request, email, 'cafe-jasmin', 'Livia');

    // « Téléphone » du client : carte ouverte
    const clientCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const clientPage = await clientCtx.newPage();
    await clientPage.goto('/connexion');
    await uiLogin(clientPage, email, CLIENT_PASSWORD);
    await clientPage.waitForURL(/\/mes-cartes$/);
    await clientPage.goto(`/mes-cartes/${card.cardId}`);
    await expect(clientPage.getByLabel('0 tampons sur 10').first()).toBeVisible();
    await expect(clientPage.getByText('En direct')).toBeVisible({ timeout: 20000 });

    // Tableau de bord du gérant : ouvert
    const mgrCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const mgr = await mgrCtx.newPage();
    await mgr.goto('/pro/connexion');
    await uiLogin(mgr, 'gerant.jasmin@demo.test');
    await mgr.waitForURL(/\/pro\/scanner/);
    await mgr.goto('/pro/statistiques');
    await expect(mgr.getByText('Activité récente')).toBeVisible();
    await expect(mgr.getByText('En direct').first()).toBeVisible({ timeout: 20000 });
    const kpi = mgr.locator('.kpi', { hasText: 'Achats validés' }).locator('.kpi-value');
    const before = Number(await kpi.innerText());

    // Employé : scanner, code de secours, achat confirmé
    const staffCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const staff = await staffCtx.newPage();
    await staff.goto('/pro/connexion');
    await uiLogin(staff, 'salarie1.jasmin@demo.test');
    await staff.waitForURL(/\/pro\/scanner/);
    await staff.getByRole('tab', { name: 'Code de secours' }).click();
    await staff.getByLabel('Code de secours du client').fill(card.backupCode);
    await staff.getByRole('button', { name: 'Rechercher la carte' }).click();
    await expect(staff.getByRole('heading', { name: 'Livia' })).toBeVisible();
    await staff.getByLabel(/achat éligible réellement payé/).check();
    await staff.getByRole('button', { name: 'Ajouter un achat' }).click();
    await expect(staff.getByText(/Achat enregistré : 1 sur 10/)).toBeVisible();

    // Le client voit le tampon SANS recharger ; l'animation/annonce est affichée
    await expect(clientPage.getByLabel('1 tampons sur 10').first()).toBeVisible({ timeout: 10000 });
    await expect(clientPage.getByText('Nouveau tampon !')).toBeVisible();
    await clientPage.screenshot({ path: join(SHOTS, 'live-carte-client-390.png'), fullPage: false });

    // Le gérant voit l'activité et le KPI changer SANS recharger
    await expect(mgr.locator('ul[aria-live=polite]').getByText('Livia').first()).toBeVisible({ timeout: 10000 });
    await expect.poll(async () => Number(await kpi.innerText()), { timeout: 10000 }).toBe(before + 1);
    await mgr.screenshot({ path: join(SHOTS, 'live-dashboard-1280.png') });

    // Un collègue valide un autre achat (autre appareil) : le scanner affiché l'indique et se resynchronise
    const other = await staffCtx.browser()!.newContext(); // autre session employé (autre appareil)
    const s2 = await apiLogin(other.request, 'salarie2.jasmin@demo.test', 'pro');
    await buyViaApi(other.request, s2, card.cardId, 1);
    await expect(staff.getByText(/validé sur cette carte par un collègue/)).toBeVisible({ timeout: 10000 });
    await expect(clientPage.getByLabel('2 tampons sur 10').first()).toBeVisible({ timeout: 10000 });

    // 10e achat : cadeau créé et annoncé en direct, compteur remis à zéro
    await buyViaApi(other.request, s2, card.cardId, 8);
    await expect(clientPage.getByText('Cadeau débloqué !')).toBeVisible({ timeout: 15000 });
    await expect(clientPage.getByLabel('0 tampons sur 10').first()).toBeVisible();
    await expect(clientPage.getByLabel('1 cadeaux disponibles')).toBeVisible();
    await clientPage.screenshot({ path: join(SHOTS, 'live-cadeau-client-390.png') });

    // Utilisation du cadeau par l'employé : annoncée au client
    await staff.getByRole('button', { name: /Scanner (la carte suivante|une autre carte)/ }).click();
    await staff.getByRole('tab', { name: 'Code de secours' }).click();
    await staff.getByLabel('Code de secours du client').fill(card.backupCode);
    await staff.getByRole('button', { name: 'Rechercher la carte' }).click();
    await staff.getByRole('button', { name: 'Sélectionner ce cadeau' }).click();
    await staff.getByRole('button', { name: 'Utiliser ce cadeau' }).click();
    await expect(staff.getByText(/Cadeau utilisé\. Aucun tampon/)).toBeVisible();
    await expect(clientPage.getByText('Cadeau utilisé.')).toBeVisible({ timeout: 10000 });
    await expect(clientPage.getByLabel('0 cadeaux disponibles')).toBeVisible();

    await clientCtx.close(); await mgrCtx.close(); await staffCtx.close(); await other.close();
  });

  test('coupure réseau : indicateur « hors ligne », puis resynchronisation automatique à la reconnexion (aucun doublon)', async ({ browser, request }) => {
    const email = `net-${Date.now()}@demo.test`;
    const card = await createCardViaApi(request, email, 'cafe-jasmin', 'Nils');
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.goto('/connexion');
    await uiLogin(page, email, CLIENT_PASSWORD);
    await page.waitForURL(/\/mes-cartes$/);
    await page.goto(`/mes-cartes/${card.cardId}`);
    await expect(page.getByText('En direct')).toBeVisible({ timeout: 20000 });

    await ctx.setOffline(true);
    await expect(page.getByText(/Hors ligne|Hors connexion/).first()).toBeVisible({ timeout: 15000 });
    // un achat est validé pendant la coupure (autre appareil)
    const staffCtx = await browser.newContext();
    const s = await apiLogin(staffCtx.request, 'salarie1.jasmin@demo.test', 'pro');
    await buyViaApi(staffCtx.request, s, card.cardId, 2);
    await ctx.setOffline(false);
    // à la reconnexion, la carte se resynchronise par REST : 2 tampons exactement (pas 0, pas 4)
    await expect(page.getByLabel('2 tampons sur 10').first()).toBeVisible({ timeout: 30000 });
    await staffCtx.close(); await ctx.close();
  });
});
