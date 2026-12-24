import { chromium } from '@playwright/test';
const b = await chromium.launch();
for (const [w, h, zone, lang] of [[390, 844, '', 'fr'], [320, 700, '?zone=eu', 'ar'], [1280, 900, '', 'fr']]) {
  const ctx = await b.newContext({ viewport: { width: w, height: h } });
  await ctx.addCookies([{ name: 'cc_lang', value: lang, url: 'http://localhost:3000' }]);
  const p = await ctx.newPage(); await p.goto(`http://localhost:3000/tarifs${zone}`);
  const sw = await p.evaluate(() => document.documentElement.scrollWidth); console.log(w, lang, zone || 'tous', 'scrollWidth', sw);
  const el = p.getByTestId('pay-methods'); await el.scrollIntoViewIfNeeded();
  await el.screenshot({ path: `C:/tmp/poster/tarifs-${w}-${lang}.png` }); await ctx.close();
}
await b.close();
