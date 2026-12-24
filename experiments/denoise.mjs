// Compares denoiser settings with a long render. Usage: node experiments/denoise.mjs <time> <samples> <out.png>
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
const status = JSON.parse(execFileSync(process.execPath, ['packages/agent/src/cli.ts', 'host.status'], { encoding: 'utf8' }));
const [, , time, samples, out] = process.argv;
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--force-high-performance-gpu', '--enable-webgpu-developer-features', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1480, height: 860 } });
page.on('pageerror', (e) => console.log(e.message)); page.on('console', (m) => { if (m.type() === 'error') console.log(m.text().slice(0, 500)); });
await page.goto(status.studio.split('#')[0]); await page.waitForFunction(() => globalThis.genesis, null, { timeout: 30000 });
console.log(await page.evaluate(async ([time, samples]) => {
  const e = genesis.engine, w = 480, h = 272;
  return e.exclusive(async () => {
    const cooked = await e.cook(time), view = e.view(cooked, { time, width: w, height: h });
    await e.check(cooked);
    const shot = async (n, k, tune) => { if (tune) e.post.tune = tune; await e.post.resolve(w, h, e.tracer.accum, e.tracer.guide, n, k); return new Uint8ClampedArray((await e.gpu.readRgba8(await e.post.finish({ ...cooked.document.grade, grain: 0 }, 1))).buffer); };
    e.tracer.reset(w, h); for (let i = 0; i < samples; i++) await e.tracer.sample(view, { seed: 1 });
    const results = [];
    for (const [name, k, tune] of [['none', 0], ['old', 1.5, [0, 0, 1]], ['var5', 1.5, [0, 0, 2]], ['var7', 1.5, [0, 0, 3]], ['g1', 1.5, [1, 1, 2]], ['g2', 1.5, [1, 2, 2]], ['g4', 1.5, [1, 4, 2]], ['g2 k2.5', 2.5, [1, 2, 2]], ['g4 k2.5', 2.5, [1, 4, 3]], ['old k3', 3, [0, 0, 1]]]) results.push([name, await shot(samples, k, tune)]);
    e.tracer.reset(w, h); const N = 320; for (let i = 0; i < N; i++) await e.tracer.sample(view, { seed: 99 });
    const ref = await shot(N, 0);
    const err = (p) => { let s = 0; for (let i = 0; i < p.length; i++) if (i % 4 < 3) s += (p[i] - ref[i]) ** 2; return Math.sqrt(s / (w * h * 3)).toFixed(2); };
    document.body.innerHTML = '<canvas id=c width=1440 height=816></canvas>'; document.body.style.margin = 0; const x = c.getContext('2d');
    const pick = ['none', 'old', 'g2', 'g4', 'g4 k2.5', 'old k3', 'var7', 'g2 k2.5'];
    [...pick.map((n) => results.find((r) => r[0] === n)[1]), ref].forEach((p, i) => x.putImageData(new ImageData(p, w, h), (i % 3) * w, Math.floor(i / 3) * h));
    return results.map(([n, p]) => `${n}: ${err(p)}`).join('  ');
  });
}, [Number(time), Number(samples)]));
await page.locator('#c').screenshot({ path: out });
await browser.close();
