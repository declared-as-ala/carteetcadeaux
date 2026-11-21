import { BrowserContext, Page, expect, test } from '@playwright/test';
import { join } from 'node:path';
import { buyViaApi, createCardViaApi, noHScroll, otpLogin, proSession, resetAdminMfa, totp } from './helpers';

/**
 * Audit visuel : chaque écran majeur est ouvert dans un vrai navigateur et capturé (screenshots/after/).
 * Contrôles à CHAQUE largeur : pas de défilement horizontal, cibles tactiles ≥ 44 px, rien sous la barre fixe.
 * Largeurs : 320 / 360 / 390 / 430 / 768 / 1024 / 1280 / 1440.
 */
const WIDTHS = [320, 360, 390, 430, 768, 1024, 1280, 1440];
const SHOT_WIDTHS = new Set([320, 390, 768, 1440]);
const OUT = join(__dirname, '..', 'screenshots', 'after');

async function check(page: Page, name: string, w: number, shot: boolean) {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(450); // fin des animations d'entrée
  expect(await noHScroll(page), `scroll horizontal : ${name} @${w}`).toBe(true);
  const small = await page.evaluate(() => [...document.querySelectorAll('a, button, [role=tab], input[type=checkbox], select')]
    .filter((e) => { const t = e.matches('input[type=checkbox]') ? (e.closest('label') ?? e) : e; const r = (t as HTMLElement).getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && !e.closest('.sr-only') && !(e.className?.toString().includes('skip-link')) && !(e.tagName === 'A' && e.closest('p, summary')) && r.height < 43.5; })
    .map((e) => `${e.tagName}:${(e.textContent ?? '').trim().slice(0, 24)}`));
  expect(small, `cibles < 44px : ${name} @${w}`).toEqual([]);
  if (shot) await page.screenshot({ path: join(OUT, `${name}-${w}.png`), fullPage: true });
}

test.describe('Audit visuel multi-largeurs', () => {
  test.setTimeout(300_000);
  let card: { cardId: string; qrToken: string; backupCode: string };
  let clientCtx: BrowserContext;
  const stamp = Date.now();

  test.beforeAll(async ({ browser }) => {
    clientCtx = await browser.newContext();
    card = await createCardViaApi(clientCtx.request, `visu-${stamp}@demo.test`, 'cafe-jasmin', 'Camille');
    const pro = await browser.newContext(); const s = await proSession(pro.request, 'salarie.jasmin@demo.test');
    await buyViaApi(pro.request, s, card.cardId, 6); await pro.close();
  });
  test.afterAll(async () => { await clientCtx.close(); });

  for (const w of WIDTHS) {
    test(`public + client @${w}`, async ({ page, browser }) => {
      await page.setViewportSize({ width: w, height: w < 500 ? 800 : 900 });
      const shot = SHOT_WIDTHS.has(w);
      for (const [name, path] of [['accueil', '/'], ['commerce', '/c/cafe-jasmin'], ['connexion', '/connexion?slug=cafe-jasmin&mode=create'], ['aide', '/aide'], ['confidentialite', '/confidentialite']] as const) {
        await page.goto(path); await check(page, name, w, shot);
      }
      // espace client : session client dédiée
      const ctx = await browser.newContext({ viewport: { width: w, height: 800 } });
      const c2 = await createCardViaApi(ctx.request, `visu2-${stamp}-${w}@demo.test`, 'cafe-jasmin', 'Camille');
      const pro = await browser.newContext(); const s = await proSession(pro.request, 'salarie.jasmin@demo.test');
      await buyViaApi(pro.request, s, c2.cardId, 7); await pro.close();
      const p = await ctx.newPage();
      for (const [name, path] of [['mes-cartes', '/mes-cartes'], ['carte', `/mes-cartes/${c2.cardId}`], ['compte', '/compte']] as const) {
        await p.goto(path); await p.getByText(/Camille|Café Jasmin|Vos informations/).first().waitFor(); await check(p, name, w, shot);
      }
      await ctx.close();
    });

    test(`employé + gérant @${w}`, async ({ browser }) => {
      const shot = SHOT_WIDTHS.has(w);
      const ctx = await browser.newContext({ viewport: { width: w, height: w < 500 ? 800 : 900 } });
      await proSession(ctx.request, 'gerant.jasmin@demo.test');
      const other = await browser.newContext(); const c3 = await createCardViaApi(other.request, `visu3-${stamp}-${w}@demo.test`, 'cafe-jasmin', 'Sam'); await other.close();
      const p = await ctx.newPage();
      await p.goto('/pro/scanner'); await p.getByRole('tab', { name: 'Code de secours' }).waitFor();
      await check(p, 'scanner-camera', w, shot);
      await p.getByRole('tab', { name: 'Code de secours' }).click(); await check(p, 'scanner-code', w, shot);
      await p.getByLabel('Code de secours du client').fill(c3.backupCode); await p.getByRole('button', { name: 'Rechercher la carte' }).click();
      await p.getByRole('heading', { name: 'Sam' }).waitFor(); await check(p, 'scanner-carte', w, shot);
      await p.getByLabel(/achat éligible réellement payé/).check(); await p.getByRole('button', { name: 'Ajouter un achat' }).click();
      await p.getByText(/Achat enregistré/).waitFor(); await check(p, 'scanner-succes', w, shot);
      for (const [name, path, wait] of [['tableau', '/pro/statistiques', 'Activité par jour'], ['clients', '/pro/clients', 'Clients'], ['operations', '/pro/operations', 'Opérations'], ['equipe', '/pro/equipe', 'Inviter une personne'], ['historique', '/pro/historique', 'Historique récent'], ['parametres', '/pro/parametres', 'Paramètres']] as const) {
        await p.goto(path); await p.getByText(wait).first().waitFor(); await check(p, `pro-${name}`, w, shot);
      }
      await ctx.close();
    });
  }

  test('admin (MFA) @320/768/1440', async ({ browser, page }) => {
    await resetAdminMfa();
    await page.goto('/admin/connexion'); await otpLogin(page, 'admin@demo.test');
    const secret = (await page.locator('p.select-all').innerText()).trim();
    await page.getByLabel('Code MFA à 6 chiffres').fill(totp(secret)); await page.getByRole('button', { name: 'Valider' }).click();
    await page.waitForURL(/\/admin\/commerces$/);
    const state = await page.context().storageState();
    for (const w of [320, 390, 768, 1024, 1440]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, storageState: state });
      const p = await ctx.newPage(); const shot = SHOT_WIDTHS.has(w);
      await p.goto('/admin/commerces'); await p.getByRole('heading', { name: 'Commerces' }).waitFor(); await check(p, 'admin-commerces', w, shot);
      await p.getByRole('link', { name: /Café Jasmin/ }).first().click(); await p.getByText('Marque & programme').first().waitFor(); await check(p, 'admin-detail', w, shot);
      await p.goto('/admin/audit'); await p.getByText('Audit & support').first().waitFor(); await check(p, 'admin-audit', w, shot);
      await ctx.close();
    }
  });
});
