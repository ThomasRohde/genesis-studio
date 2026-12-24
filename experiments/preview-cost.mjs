// Where the preview spends its time: CPU, vertices or pixels. Usage: node experiments/preview-cost.mjs
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
const status = JSON.parse(execFileSync(process.execPath, ['packages/agent/src/cli.ts', 'host.status'], { encoding: 'utf8' }));
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--force-high-performance-gpu', '--enable-webgpu-developer-features', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 960 } });
page.on('pageerror', (e) => console.log(e.message));
await page.goto(status.studio.split('#')[0]); await page.waitForFunction(() => globalThis.genesis, null, { timeout: 30000 });
console.log(JSON.stringify(await page.evaluate(async () => {
  const e = genesis.engine, out = {};
  return e.exclusive(async () => {
    for (const [name, shot, t0] of [['hero', 'hero', 4], ['cradle', 'cradle', 12]]) for (const [w, h] of [[64, 40], [512, 288], [1024, 576]]) {
      const cpu = [], all = [];
      for (let i = 0; i < 16; i++) { const time = t0 + i / 24, a = performance.now(), c = await e.cook(time); await e.preview(e.view(c, { time, width: w, height: h, shot })); const b = performance.now(); await e.gpu.device.queue.onSubmittedWorkDone(); cpu.push(b - a); all.push(performance.now() - a); }
      const m = (x) => +x.slice(3).sort((p, q) => p - q)[6].toFixed(1); out[`${name} ${w}`] = { cpu: m(cpu), all: m(all) };
    }
    const c = e.cook ? await e.cook(4) : null; let tri = 0, inst = 0;
    const rows = c.scene.instances.map((s) => { const n = s.shape.kind === 'mesh' ? (s.shape.indices?.length ?? 0) / 3 : 0; tri += n * s.count; inst += s.count; return [s.name, s.count, n, Math.round(n * s.count / 1000)]; }).sort((a, b) => b[3] - a[3]).slice(0, 8);
    return { out, triangles: tri, instances: inst, rows };
  });
}), null, 1).replace(/\n\s+/g, ' '));
await browser.close();
