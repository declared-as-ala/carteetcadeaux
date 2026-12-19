import { expect, test } from '@playwright/test';
import { join } from 'node:path';
import { CLIENT_PASSWORD, SHOTS, buyViaApi, createCardViaApi, lastLink, noHScroll, proSession, uiLogin } from './helpers';

const run = Date.now();
const gname = `Gaëlle${String(run).slice(-5)}`;
const invitee = `nouveau-${run}@demo.test`;

test.describe.serial('Dashboard Gérant (Café Jasmin)', () => {
  test('équipe : invitation → accès actif → révocation immédiate', async ({ browser, request }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mgr = await ctx.newPage();
    await mgr.goto('/pro/connexion');
    await uiLogin(mgr, 'gerant.jasmin@demo.test');
    await mgr.waitForURL(/\/pro\/scanner/);
    // Un gérant voit les onglets de gestion ; un salarié ne les verrait pas.
    for (const t of ['Opérations', 'Tableau', 'Clients']) await expect(mgr.getByRole('link', { name: t, exact: true }).first()).toBeVisible();
    await mgr.goto('/pro/equipe');   // « Équipe » est dans le menu « Plus » sur mobile
    await expect(mgr.getByRole('heading', { name: 'Équipe' })).toBeVisible();

    await mgr.getByLabel('E-mail de la personne').fill(invitee);
    await mgr.getByRole('button', { name: 'Inviter', exact: true }).click();
    await expect(mgr.getByText('Invitation envoyée.')).toBeVisible();
    await expect(mgr.getByText(invitee)).toBeVisible();
    expect(await noHScroll(mgr)).toBe(true);
    await mgr.screenshot({ path: join(SHOTS, 'gerant-equipe-390.png'), fullPage: true });

    // La personne invitée obtient un accès pro UNIQUEMENT grâce à l'invitation.
    const staffCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const staff = await staffCtx.newPage();
    await staff.goto('/pro/connexion');
    // Première connexion : le lien d'invitation reçu par e-mail permet de choisir son mot de passe (et seulement lui).
    await staff.goto(await lastLink(invitee));
    await staff.getByLabel('Choisissez votre mot de passe').fill(CLIENT_PASSWORD);
    await staff.getByLabel('Confirmez le mot de passe').fill(CLIENT_PASSWORD);
    await staff.getByRole('button', { name: 'Définir mon mot de passe' }).click();
    await expect(staff.getByText(/Mot de passe enregistré/)).toBeVisible();
    await staff.goto('/pro/connexion');
    await uiLogin(staff, invitee, CLIENT_PASSWORD);
    await staff.waitForURL(/\/pro\/scanner/);
    await expect(staff.getByRole('link', { name: 'Équipe' })).toHaveCount(0);   // salarié : pas de gestion
    await staff.goto('/pro/equipe');                                              // route gérant : refusée côté serveur
    await expect(staff.getByText(/Chargement impossible|Réservé au gérant|accès/i).first()).toBeVisible();

    // Révocation par le gérant : effet immédiat sur la session déjà ouverte.
    await mgr.reload();
    await mgr.goto('/pro/equipe');
    const card = mgr.locator('li', { hasText: invitee });
    await card.getByRole('button', { name: 'Révoquer l’accès' }).click();
    await mgr.getByRole('dialog').getByRole('button', { name: 'Révoquer l’accès' }).click();
    await expect(mgr.getByText('Accès révoqué immédiatement.')).toBeVisible();
    await staff.goto('/pro/scanner');
    await staff.waitForURL(/\/pro\/connexion/);                                    // plus d'accès, sans reconnexion préalable
    await ctx.close(); await staffCtx.close();
    void request;
  });

  test('opérations, correction du dernier achat, statistiques, export CSV', async ({ browser, request, baseURL }) => {
    const client = await createCardViaApi(request, `gm-${run}@demo.test`, 'cafe-jasmin', gname);
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const api = ctx.request;
    const s = await proSession(api, 'gerant.jasmin@demo.test');
    await buyViaApi(api, s, client.cardId, 3);

    const page = await ctx.newPage();
    await page.goto('/pro/operations');
    await expect(page.getByRole('heading', { name: 'Opérations' })).toBeVisible();
    const row = page.locator('tr', { hasText: gname });
    await expect(row.first()).toBeVisible();
    // Seul le dernier achat de la carte propose « Annuler ».
    await expect(page.locator('tr', { hasText: gname }).getByRole('button', { name: 'Annuler' })).toHaveCount(1);
    await page.screenshot({ path: join(SHOTS, 'gerant-operations-1280.png'), fullPage: true });

    await page.locator('tr', { hasText: gname }).getByRole('button', { name: 'Annuler' }).click();
    const dlg = page.getByRole('dialog', { name: 'Annuler le dernier achat' });
    await expect(dlg).toBeVisible();
    await expect(dlg.getByRole('button', { name: 'Confirmer l’annulation' })).toBeDisabled();   // motif obligatoire
    await dlg.getByLabel(/Motif/).fill('Erreur de saisie constatée');
    await dlg.getByRole('button', { name: 'Confirmer l’annulation' }).click();
    await expect(page.getByText(/Correction enregistrée/)).toBeVisible();
    await expect(page.locator('tr', { hasText: gname }).getByText(/Motif : Erreur de saisie constatée/)).toBeVisible();          // compensation visible, initial conservé
    await expect(page.locator('tr', { hasText: gname }).getByRole('button', { name: 'Annuler' })).toHaveCount(0); // plus de chaînage

    // Statistiques : 4 KPI distincts + définitions
    await page.goto('/pro/statistiques');
    for (const k of ['Nouveaux clients', 'Tampons distribués', 'Cadeaux gagnés', 'Cadeaux utilisés']) await expect(page.locator('dt', { hasText: new RegExp('^' + k + '
    await page.screenshot({ path: join(SHOTS, 'gerant-stats-1280.png'), fullPage: true });

    // Export CSV : limité au commerce, cellules protégées
    const href = await page.getByRole('link', { name: /Exporter/ }).getAttribute('href');
    const csv = await api.get(`${baseURL}${href}`);
    expect(csv.status()).toBe(200);
    expect(csv.headers()['content-type']).toContain('text/csv');
    const text = await csv.text();
    expect(text).toContain(gname);
    expect(text).toContain('PURCHASE_REVERSAL');
    expect(text).not.toContain('Boulangerie');
    for (const w of [360, 768]) {
      await page.setViewportSize({ width: w, height: 900 });
      for (const p of ['/pro/operations', '/pro/statistiques', '/pro/equipe', '/pro/historique']) { await page.goto(p); await page.waitForLoadState('networkidle'); expect(await noHScroll(page), `${p}@${w}`).toBe(true); }
      await page.screenshot({ path: join(SHOTS, `gerant-stats-${w}.png`), fullPage: true });
    }
    await ctx.close();
  });

  test('isolation : le gérant de la boulangerie ne voit rien du Café Jasmin', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    await page.goto('/pro/connexion');
    await uiLogin(page, 'gerant.ble@demo.test');
    await page.waitForURL(/\/pro\/scanner/);
    await expect(page.getByText('Boulangerie Blé Doré').first()).toBeVisible();
    await page.goto('/pro/operations');
    await expect(page.getByText(gname)).toHaveCount(0);
    await ctx.close();
  });
});
) })).toBeVisible();
    await expect(page.getByText('Tampons distribués = achats validés non annulés pendant la période.')).toBeVisible();
    await page.screenshot({ path: join(SHOTS, 'gerant-stats-1280.png'), fullPage: true });

    // Export CSV : limité au commerce, cellules protégées
    const href = await page.getByRole('link', { name: /Exporter/ }).getAttribute('href');
    const csv = await api.get(`${baseURL}${href}`);
    expect(csv.status()).toBe(200);
    expect(csv.headers()['content-type']).toContain('text/csv');
    const text = await csv.text();
    expect(text).toContain(gname);
    expect(text).toContain('PURCHASE_REVERSAL');
    expect(text).not.toContain('Boulangerie');
    for (const w of [360, 768]) {
      await page.setViewportSize({ width: w, height: 900 });
      for (const p of ['/pro/operations', '/pro/statistiques', '/pro/equipe', '/pro/historique']) { await page.goto(p); await page.waitForLoadState('networkidle'); expect(await noHScroll(page), `${p}@${w}`).toBe(true); }
      await page.screenshot({ path: join(SHOTS, `gerant-stats-${w}.png`), fullPage: true });
    }
    await ctx.close();
  });

  test('isolation : le gérant de la boulangerie ne voit rien du Café Jasmin', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    await page.goto('/pro/connexion');
    await uiLogin(page, 'gerant.ble@demo.test');
    await page.waitForURL(/\/pro\/scanner/);
    await expect(page.getByText('Boulangerie Blé Doré').first()).toBeVisible();
    await page.goto('/pro/operations');
    await expect(page.getByText(gname)).toHaveCount(0);
    await ctx.close();
  });
});
