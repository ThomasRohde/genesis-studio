// Cost of one path-tracing pass: fixed part and part per pixel. Usage: node experiments/trace-cost.mjs
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
const status = JSON.parse(execFileSync(process.execPath, ['packages/agent/src/cli.ts', 'host.status'], { encoding: 'utf8' }));
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--force-high-performance-gpu', '--enable-webgpu-developer-features', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
await page.goto(status.studio.split('#')[0]); await page.waitForFunction(() => globalThis.genesis, null, { timeout: 30000 });
console.log(JSON.stringify(await page.evaluate(async () => {
  const e = genesis.engine, out = {};
  return e.exclusive(async () => {
    for (const [name, t] of [['hero', 4], ['cradle', 12], ['heart', 21]]) { const c = await e.cook(t); await e.check(c); for (const [w, h] of [[64, 40], [960, 544]]) for (const b of [4, 8, 14]) {
      const v = e.view(c, { time: t, width: w, height: h }); e.tracer.reset(w, h); const N = 10, a = performance.now(); let cpu = 0;
      for (let i = 0; i < N; i++) { const q = performance.now(); await e.tracer.sample(v, { seed: 1, maxBounces: b }); cpu += performance.now() - q; } await e.gpu.device.queue.onSubmittedWorkDone();
      out[`${name} ${w} b${b}`] = [+((performance.now() - a) / N).toFixed(1), +(cpu / N).toFixed(1)];
    } } return out; });
})));
await browser.close();
