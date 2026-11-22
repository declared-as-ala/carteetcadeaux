import AxeBuilder from '@axe-core/playwright';
import { BrowserContext, Page, expect, test } from '@playwright/test';
import { join } from 'node:path';
import { buyViaApi, createCardViaApi, noHScroll, proSession } from './helpers';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const VIEWPORTS = [{ width: 360, height: 780 }, { width: 768, height: 1024 }, { width: 1280, height: 800 }];

async function audit(page: Page, label: string) {
  await page.waitForLoadState('networkidle');
  const r = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const bad = r.violations.map((v) => `${v.id} (${v.impact}) x${v.nodes.length}: ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  expect(bad, `${label}\n${bad.join('\n')}`).toEqual([]);
}

test.describe('Audit accessibilité WCAG 2.1/2.2 AA (axe-core) — 360 / 768 / 1280 px', () => {
  for (const vp of VIEWPORTS) {
    test(`pages publiques @${vp.width}`, async ({ page }) => {
      await page.setViewportSize(vp);
      for (const p of ['/', '/c/cafe-jasmin', '/connexion?slug=cafe-jasmin&mode=create', '/connexion?mode=recover', '/aide', '/confidentialite', '/pro/connexion', '/admin/connexion']) {
        await page.goto(p); await audit(page, `${p} @${vp.width}`);
        expect(await noHScroll(page), `scroll horizontal ${p}`).toBe(true);
      }
    });

    test(`espace client @${vp.width}`, async ({ browser }) => {
      const ctx: BrowserContext = await browser.newContext({ viewport: vp });
      const card = await createCardViaApi(ctx.request, `a11y-${Date.now()}-${vp.width}@demo.test`, 'cafe-jasmin', 'Axel');
      const pro = await browser.newContext(); const s = await proSession(pro.request, 'salarie1.jasmin@demo.test');
      await buyViaApi(pro.request, s, card.cardId, 3); await pro.close();
      const page = await ctx.newPage();
      for (const p of ['/mes-cartes', `/mes-cartes/${card.cardId}`]) { await page.goto(p); await page.getByText(/Axel|Café Jasmin/).first().waitFor(); await audit(page, `${p} @${vp.width}`); }
      await ctx.close();
    });

    test(`espace salarié/gérant @${vp.width}`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: vp });
      await proSession(ctx.request, 'gerant.jasmin@demo.test');
      const page = await ctx.newPage();
      for (const p of ['/pro/scanner', '/pro/historique', '/pro/operations', '/pro/statistiques', '/pro/equipe']) {
        await page.goto(p); await page.locator('main h1, main h2').first().waitFor(); await audit(page, `${p} @${vp.width}`);
      }
      // état « carte trouvée » du scanner
      const other = await browser.newContext();   // contexte distinct : même nom de cookie de session
      const card = await createCardViaApi(other.request, `a11y-pro-${Date.now()}-${vp.width}@demo.test`, 'cafe-jasmin', 'Sam');
      await other.close();
      await page.goto('/pro/scanner');
      await page.getByRole('tab', { name: 'Code de secours' }).click();
      await page.getByLabel('Code de secours du client').fill(card.backupCode);
      await page.getByRole('button', { name: 'Rechercher la carte' }).click();
      await page.getByRole('heading', { name: 'Sam' }).waitFor();
      await audit(page, `scanner-carte @${vp.width}`);
      await ctx.close();
    });

    test(`espace admin @${vp.width}`, async ({ browser }) => {
      test.skip(!require('node:fs').existsSync(join(__dirname, '..', '.admin-state.json')), 'session admin absente (lancer admin.spec.ts avant)');
      const ctx = await browser.newContext({ viewport: vp, storageState: join(__dirname, '..', '.admin-state.json') });
      const page = await ctx.newPage();
      await page.goto('/admin/commerces'); await page.getByRole('heading', { name: 'Commerces' }).waitFor(); await audit(page, `/admin/commerces @${vp.width}`);
      await page.getByRole('link', { name: /Café Jasmin/ }).click(); await page.getByRole('heading', { name: 'Café Jasmin' }).waitFor();
      await audit(page, `/admin/commerces/[id] @${vp.width}`);
      await ctx.close();
    });
  }
});
