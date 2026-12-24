import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { isSketch, serveSketch } from '../src/sketch.ts';

let http: Server, at = '';
beforeAll(async () => { http = createServer((q, r) => void serveSketch(q, r, 'http://127.0.0.1:1')); await new Promise<void>((done) => { http.listen(0, '127.0.0.1', done); }); at = `http://127.0.0.1:${(http.address() as AddressInfo).port}`; });
afterAll(() => { http.close(); });

it('serves two files and nothing else', async () => {
  for (const path of ['/', '/index.html', '/genesis/ping', '/genesis/rpc', '/.genesis/studio/host.json', '/@fs/package.json', '/@vite/client', '/sketch/', '/sketch.js/x', '/src/sketch/frame.ts']) expect((await fetch(at + path)).status, path).toBe(404);
  expect((await fetch(`${at}/sketch`, { method: 'POST' })).status).toBe(404);
  const page = await fetch(`${at}/sketch`);
  expect(page.status).toBe(200); expect(page.headers.get('referrer-policy')).toBe('no-referrer');
  const policy = page.headers.get('content-security-policy') ?? '';
  expect(policy).toContain("default-src 'none'"); expect(policy).toContain('frame-ancestors http://127.0.0.1:1'); expect(policy).not.toMatch(/connect-src|img-src|unsafe-eval|https?:\/\/(?!127\.0\.0\.1:1)/);
});
it('knows the names of sketch origins', () => {
  expect(isSketch('s4k2x.localhost:81', 81)).toBe(true);
  for (const host of [undefined, 'localhost:81', '127.0.0.1:81', 's4k2x.localhost:82', 's4k2x.localhost', 'S4.localhost:81', 's.localhost:81', 's4.localhost.example:81', 'x.s4.localhost:81', 's4.localhost:81:81', 's4xlocalhost:81']) expect(isSketch(host, 81), String(host)).toBe(false);
});
it('bundles the frame into one script', async () => {
  const code = await (await fetch(`${at}/sketch.js`)).text();
  expect(code.length).toBeGreaterThan(200_000); expect(code).not.toMatch(/^import\s/m); expect(code).not.toContain('host.json');
}, 60_000);
