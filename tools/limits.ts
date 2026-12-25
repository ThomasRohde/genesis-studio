#!/usr/bin/env node
/**
 * Opens the real studio window as it is on a weaker computer, and asks for a picture or a clear message each time, never a
 * black window. It draws on the processor, so it needs no graphics card and disturbs nobody who uses it.
 * `node tools/limits.ts` for the messages and a few scenes, `node tools/limits.ts all` for every main scene, or name some.
 */
import { resolve } from 'node:path';
import { mkdirSync } from 'node:fs';
import { chromium, type Page } from 'playwright-core';
import { createServer } from 'vite';
import { decodePng } from './image.ts';

const ROOT = resolve(import.meta.dirname, '..'), OUT = resolve(ROOT, 'out/quality/limits'), WAIT = 240_000;
const MAIN = ['calibration', 'perpetual-machine', 'infinite-cathedral', 'perfect-order', 'light-laboratory', 'world-engine', 'emergence', 'liquid-alchemy'];
/** What WebGPU promises on every computer: a device gets exactly this when a page asks for nothing more. */
const SMALLEST = `const P = GPUAdapter.prototype, real = P.requestDevice; P.requestDevice = function (d) { return real.call(this, { ...d, requiredLimits: {} }); };`;
interface Case { readonly name: string; /** Runs in the page before the studio does. */ readonly plant: string; readonly scene?: string; /** What must be readable. Without it, a picture must come. */ readonly says?: RegExp }
const messages: readonly Case[] = [
  { name: 'no WebGPU', plant: `delete Navigator.prototype.gpu;`, says: /needs WebGPU.*Chrome or Edge/s },
  { name: 'no graphics card', plant: `GPU.prototype.requestAdapter = async () => null;`, says: /No graphics card was found.*driver/s },
  { name: 'a card that refuses', plant: `GPUAdapter.prototype.requestDevice = async () => { throw new Error('planted refusal'); };`, says: /did not start.*planted refusal/s },
  { name: 'a card that keeps stopping', plant: `const P = GPUAdapter.prototype, real = P.requestDevice; P.requestDevice = async function (d) { const x = await real.call(this, d); Object.defineProperty(x, 'lost', { value: new Promise((r) => setTimeout(() => r({ reason: 'unknown', message: 'planted' }), 1500)) }); return x; };`, says: /keeps stopping.*Start with the test scene/s },
  { name: 'no memory left', plant: `const P = GPUAdapter.prototype, real = P.requestDevice; P.requestDevice = async function (d) { const x = await real.call(this, d); setTimeout(() => x.dispatchEvent(new GPUUncapturedErrorEvent('uncapturederror', { error: new GPUOutOfMemoryError('Out of memory') })), 1500); return x; };`, says: /no memory left/ },
];
const asked = process.argv.slice(2), scenes = asked.includes('all') ? MAIN : asked.length ? asked : ['calibration', 'liquid-alchemy'];
for (const s of scenes) if (!MAIN.includes(s)) { console.error(`no main scene "${s}": ${MAIN.join(', ')}`); process.exit(2); }
const cases: readonly Case[] = [...(asked.length && !asked.includes('all') ? [] : messages), ...scenes.map((scene): Case => ({ name: `the smallest limits, ${scene}`, plant: SMALLEST, scene }))];

const text = (page: Page, where: string): Promise<string> => page.evaluate((w) => [...document.querySelectorAll<HTMLElement>(w)].map((e) => e.innerText).join('\n'), where).catch(() => '');
/** Share of the picture that is not black, or null while the studio still says that it prepares one. */
async function lightIn(page: Page): Promise<number | null> {
  const canvas = page.locator('.stage canvas').first();
  if (!(await canvas.isVisible().catch(() => false))) return null;
  const { width, height, rgba: data } = decodePng(await canvas.screenshot({ timeout: 60_000 }));
  let lit = 0; for (let i = 0; i < width * height; i++) if (Math.max(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]) > 12) lit++;
  return lit / (width * height);
}

mkdirSync(OUT, { recursive: true });
const server = await createServer({ root: resolve(ROOT, 'apps/studio'), configFile: resolve(ROOT, 'vite.config.ts'), cacheDir: resolve(OUT, 'vite'), server: { port: 0, host: '127.0.0.1', hmr: false, watch: null }, logLevel: 'silent' });
await server.listen();
const { port } = server.httpServer!.address() as { port: number };
let failed = 0;
try {
  for (const c of cases) {
    const browser = await chromium.launch({ channel: 'chrome', args: ['--use-webgpu-adapter=swiftshader', '--enable-unsafe-swiftshader', '--enable-unsafe-webgpu', '--use-angle=swiftshader', '--mute-audio'] });
    const began = Date.now();
    try {
      const page = await browser.newPage({ viewport: { width: 1000, height: 640 } });
      await page.addInitScript(`localStorage.setItem('genesis.start-page', 'off'); localStorage.setItem('genesis.sound.heard', 'off'); localStorage.setItem('genesis.refine', 'off'); ${c.scene ? `localStorage.setItem('genesis.scene', '${c.scene}');` : ''} ${c.plant}`);
      await page.goto(`http://127.0.0.1:${port}/`);
      let said = '', light: number | null = null, ok = false;
      while (!ok && Date.now() - began < WAIT) {
        await page.waitForTimeout(500);
        // The notice that the processor draws is always there, so only a problem over the picture explains a missing picture.
        said = await text(page, c.says ? '.fatal, .problems, .notice' : '.fatal, .problems');
        if (c.says) ok = c.says.test(said);
        else { light = await lightIn(page).catch(() => null); ok = (light !== null && light > 0.02) || /this graphics card allows/.test(said); }
      }
      await page.screenshot({ path: resolve(OUT, `${c.name.replace(/[^a-z-]+/gi, '-')}.png`), timeout: 60_000 }).catch(() => {});
      if (!ok) failed++;
      console.log(`${ok ? 'ok  ' : 'FAIL'} ${c.name}  (${((Date.now() - began) / 1000).toFixed(0)} s)${light !== null && light > 0.02 ? `  a picture, ${(light * 100).toFixed(0)} % of it lit` : ''}${said ? `\n     ${said.replace(/\s*\n\s*/g, ' | ').slice(0, 500)}` : ''}`);
    } catch (e) { failed++; console.log(`FAIL ${c.name}  ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`); } finally { await browser.close(); }
  }
} finally { await server.close(); }
process.exitCode = failed ? 1 : 0;
