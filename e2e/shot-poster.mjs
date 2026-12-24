import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';

const names = process.argv.slice(2);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 924, height: 1308 } });
for (const n of names) {
  const svg = readFileSync(`C:/tmp/poster/${n}.svg`, 'utf8');
  const sq = n === 'square';
  await p.setViewportSize({ width: sq ? 1080 : 924, height: sq ? 1080 : 1308 });
  await p.setContent(`<body style="margin:0;background:#888"><img style="display:block;width:100%" src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}"></body>`);
  await p.waitForTimeout(400);
  writeFileSync(`C:/tmp/poster/${n}.png`, await p.screenshot({ fullPage: false }));
}
await b.close();
