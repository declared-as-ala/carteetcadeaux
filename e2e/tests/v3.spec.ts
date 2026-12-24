import { expect, test } from '@playwright/test';

for (const lang of ['fr', 'ar']) {
  test(`menu mobile ${lang}`, async ({ page, baseURL }) => {
    test.setTimeout(180_000);
    await page.context().addCookies([{ name: 'cc_lang', value: lang, url: baseURL! }]);
    for (const width of [320, 360, 375, 390, 430, 768]) {
      await page.setViewportSize({ width, height: 844 });
      for (const path of ['/', '/tarifs', '/inscription', '/contact', '/demo', '/c/cafe-jasmin']) {
        await page.goto(path);
        const menu = page.locator('button[aria-controls="menu-mobile"]');
        await expect(menu).toBeInViewport({ ratio: 1 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth), `${path} at ${width}px`).toBeLessThanOrEqual(width);
        await menu.click();
        await expect(menu).toHaveAttribute('aria-expanded', 'true');
        await page.keyboard.press('Escape');
        await expect(menu).toBeFocused();
      }
    }
  });
}

test('pricing selection survives reload', async ({ page }) => {
  for (const [zone, country] of [['tn', 'TN'], ['eu', 'FR']]) {
    await page.goto(`/tarifs?zone=${zone}`);
    await page.locator(`a[href*="country=${country}"][href*="plan="]`).first().click();
    const radio = page.getByRole('radio', { checked: true });
    await expect(radio).toHaveCount(1);
    await page.reload();
    await expect(radio).toHaveCount(1);
  }
});

test('commercial WhatsApp is present with localized text and excluded from customer flow', async ({ page, baseURL }) => {
  for (const [lang, opening] of [['fr', 'Bonjour'], ['en', 'Hello'], ['ar', '\u0645\u0631\u062d\u0628\u064b\u0627']]) {
    await page.context().addCookies([{ name: 'cc_lang', value: lang, url: baseURL! }]);
    await page.goto('/');
    const link = new URL((await page.locator('a[href^="https://wa.me/"]').getAttribute('href'))!);
    expect(link.pathname).toBe('/21653506014');
    expect(link.searchParams.get('text')).toContain(opening);
    expect(link.searchParams.get('text')).toContain('Carte & Cadeaux');
    await page.goto('/c/cafe-jasmin');
    await expect(page.locator('a[href^="https://wa.me/"]')).toHaveCount(0);
  }
});

test('expanded commercial navigation fits desktop in all languages', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const lang of ['fr', 'en', 'ar']) {
    await page.context().addCookies([{ name: 'cc_lang', value: lang, url: baseURL! }]);
    await page.goto('/');
    await expect(page.locator('header a[href="/inscription"]:visible')).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth), lang).toBeLessThanOrEqual(1280);
  }
});
