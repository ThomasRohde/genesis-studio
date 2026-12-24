// Opens the studio in headless Chrome, runs a few steps and saves pictures. Usage: node experiments/studio-look.mjs <out-prefix> "<js step>" …
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
const status = JSON.parse(execFileSync(process.execPath, ['packages/agent/src/cli.ts', 'host.status'], { encoding: 'utf8' }));
const [, , out, ...steps] = process.argv;
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--force-high-performance-gpu', '--use-webgpu-power-preference=force-high-performance', '--enable-webgpu-developer-features', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 960 } });
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('console', m.type(), m.text().slice(0, 600)); });
page.on('pageerror', (e) => console.log('pageerror', e.message.slice(0, 600)));
await page.goto(status.studio);
await page.waitForSelector('.stage canvas, .fatal', { timeout: 30000 });
await page.waitForTimeout(6000);
await page.screenshot({ path: `${out}-0.png` });
for (const [i, s] of steps.entries()) {
  const r = await new Function('page', `return (async () => { ${s} })()`)(page).catch((e) => `step failed: ${e.message.slice(0, 500)}`);
  if (r !== undefined) console.log(i + 1, typeof r === 'string' ? r : JSON.stringify(r));
  await page.screenshot({ path: `${out}-${i + 1}.png` });
}
await browser.close();
