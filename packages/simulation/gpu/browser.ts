import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, type Page } from 'playwright-core';
import { createServer } from 'vite';

/** Opens one page of this folder in Chrome on the real GPU, waits until it has set `window[ready]`, and closes everything afterwards. */
export async function withPage<T>(file: string, ready: string, use: (page: Page) => Promise<T>): Promise<T> {
  const root = resolve(import.meta.dirname, '../../..');
  const server = await createServer({ root, configFile: false, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { allow: [root] } } });
  await server.listen();
  const { port } = server.httpServer!.address() as { port: number };
  const executablePath = [process.env['GENESIS_CHROME'], 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find((c) => c && existsSync(c));
  const browser = await chromium.launch({ ...(executablePath ? { executablePath } : { channel: 'chrome' }), args: ['--force-high-performance-gpu', '--use-webgpu-power-preference=force-high-performance', '--enable-webgpu-developer-features'] });
  try {
    const page = await browser.newPage();
    page.on('console', (m) => console.log(m.text()));
    page.on('pageerror', (e) => console.log('page error', e.message));
    await page.goto(`http://127.0.0.1:${port}/packages/simulation/gpu/${file}`);
    await page.waitForFunction((name) => name in window, ready, { timeout: 30_000 });
    return await use(page);
  } finally { await browser.close(); await server.close(); }
}
