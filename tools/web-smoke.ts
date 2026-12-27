/** Exercise the built static site with an isolated browser and a small WebMCP host. Requires WebGPU. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import type { SceneDocument } from '@genesis/sdk';
import type { Context, Tool } from '../apps/studio/src/web/site/webmcp.ts';

const site = resolve(import.meta.dirname, '../out/pages'), prefix = '/genesis-studio/';
const mime: Record<string, string> = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.html': 'text/html', '.txt': 'text/plain' };
const server = createServer(async (req, res) => {
  const name = req.url === prefix ? 'index.html' : req.url?.match(/^\/genesis-studio\/(assets\/[\w.-]+\.(?:js|css|svg)|licences\.txt)$/)?.[1];
  if (name) {
    try {
      const file = await readFile(resolve(site, name));
      res.writeHead(200, { 'Content-Type': mime[extname(name)] }); res.end(file); return;
    } catch { /* missing asset */ }
  }
  res.writeHead(404); res.end();
});
async function local(): Promise<string> {
  await readFile(resolve(site, 'index.html'));
  await new Promise<void>((done, fail) => server.on('error', fail).listen(0, '127.0.0.1', done));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  return 'http://127.0.0.1:' + address.port + prefix;
}
type Tab = Document & { tools: Map<string, Tool> };
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : 'chrome', headless: true, args: ['--mute-audio'] });
try {
  const base = process.argv.includes('--public') ? 'https://thomasrohde.github.io/genesis-studio/' : await local();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => { if (/^https?:/.test(r.url()) && !r.url().startsWith(base)) errors.push(r.url()); });
  await page.addInitScript(() => {
    const tools = new Map<string, Tool>();
    const host: Context = { registerTool(t, { signal }) {
      if (tools.has(t.name)) throw Error('Duplicate registration');
      tools.set(t.name, t); signal.addEventListener('abort', () => tools.delete(t.name));
    } };
    Object.defineProperties(document, { modelContext: { value: host }, tools: { value: tools } });
  });
  const call = (name: string, args: Record<string, unknown> = {}) => page.evaluate(({ name, args }) => {
    const t = (document as Tab).tools.get(name);
    if (!t) throw new Error('Missing tool ' + name);
    return t.execute(args);
  }, { name, args });
  const ready = () => page.waitForFunction(() => document.querySelector('.readout')?.textContent?.includes('Path traced'), undefined, { timeout: 45_000 });
  const count = (n: number) => page.waitForFunction((wanted) => (document as Tab).tools.size === wanted, n);
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  const lens = async () => (await call('scene_get') as SceneDocument).nodes.find((n) => n.id === 'camera')?.params?.focalLength;
  const scene = 'quiet-figure', edits = [{ op: 'set-param', node: 'camera', param: 'focalLength', value: 68 }];
  await page.goto(base);
  await ready(); await count(15);
  assert.equal((await call('studio_status') as { scene: string }).scene, 'perpetual-machine');
  await click('Export');
  const choose = (name: string, value: string) => page.getByRole('combobox', { name, exact: true }).selectOption(value);
  await choose('Format', 'webm'); await choose('Length', '3');
  const preview = page.waitForEvent('download', { timeout: 45_000 });
  await click('Record preview');
  const clip = await readFile(await (await preview).path());
  const media = await page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const video = document.createElement('video');
    video.muted = true;
    video.src = URL.createObjectURL(new Blob([bytes], { type: 'video/webm' }));
    try {
      await video.play();
      const pcm = await new OfflineAudioContext(2, 1, 48_000).decodeAudioData(bytes.buffer);
      return { width: video.videoWidth, height: video.videoHeight, duration: pcm.duration, audio: pcm.getChannelData(0).some((n) => Math.abs(n) > 0.001) };
    } finally { video.pause(); URL.revokeObjectURL(video.src); }
  }, clip.toString('base64'));
  assert.ok(media.width && media.height && media.audio && media.duration > 2.5 && media.duration < 3.5, JSON.stringify(media));
  assert.equal((await call('studio_status') as { playing: boolean }).playing, false);
  const previous = await call('scene_open', { scene }) as { revision: string };
  await call('studio_playback', { scene, time: 2, playing: false });
  assert.equal(await lens(), 50);
  await call('scene_edit', { scene, revision: previous.revision, edits });
  assert.equal(await lens(), 68);
  await assert.rejects(call('scene_edit', { scene, revision: previous.revision, edits }), /changed/);
  await assert.rejects(call('scene_open', { scene: 'quiet-room' }), /save/);
  await call('scene_undo', { scene }); assert.equal(await lens(), 50);
  await call('scene_redo', { scene }); assert.equal(await lens(), 68);
  await page.getByRole('checkbox', { name: 'Show woman', exact: true }).uncheck();
  await assert.rejects(call('scene_undo', { scene }), /person/);
  await click('Undo'); await click('Save');
  await assert.rejects(call('scene_undo', { scene }), /dialog/);
  const pending = page.waitForEvent('download');
  await click('Download .genesis');
  const download = await pending, bytes = await readFile(await download.path());
  await click('Save copy');
  await call('scene_open', { scene: 'untitled' }); await click('Scenes');
  await page.locator('input[type=file]').setInputFiles({ name: download.suggestedFilename(), mimeType: 'application/octet-stream', buffer: bytes });
  await page.locator('.site-head h1').filter({ hasText: 'Quiet figure' }).waitFor();
  assert.equal(await lens(), 68);
  await click('WebMCP');
  const access = page.getByLabel('Page tools');
  await access.selectOption('read'); await count(9);
  await assert.rejects(call('scene_edit', { scene, edits }), /Missing tool/);
  await access.selectOption('off'); await count(0); await click('Close');
  await page.reload(); await ready(); await count(0);
  await click('WebMCP'); await access.selectOption('edit'); await count(15); await click('Close');
  assert.equal(await lens(), 68);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const selector of ['.site-head', '.site-direct', '.transport']) {
    assert.ok(await page.locator(selector).evaluate((el) => el.scrollWidth <= el.clientWidth), selector);
  }
  assert.deepEqual(errors, []);
  console.log('Passed WebGPU, WebMCP, WebM with audio, history, file round trip, reload and narrow layout at', base);
} finally {
  await browser.close();
  server.close();
}
