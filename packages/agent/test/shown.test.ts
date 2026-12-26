import { mkdtempSync, readdirSync, rmSync, utimesSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GenesisError } from '@genesis/sdk';
import { encodePng } from '../src/png.ts';
import { isPublic, kindOf, loadLink, Shown } from '../src/shown.ts';

const png = encodePng(2, 2, new Uint8Array(16).fill(200));
const codeOf = async (f: () => unknown): Promise<string> => { try { await f(); return 'accepted'; } catch (e) { return e instanceof GenesisError ? e.diagnostics[0].code : String(e); } };

describe('pictures that a person shows', () => {
  let dir = '';
  beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'genesis-shown-')); });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  it('are kept by what they are and not by what they are called', async () => {
    const s = new Shown(join(dir, 'a')), { id } = s.add(png);
    expect(s.read(id)).toEqual({ bytes: png, type: 'image/png' });
    expect(await codeOf(() => s.add(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')))).toBe('shown.kind');
    expect(await codeOf(() => s.add(Buffer.concat([png, Buffer.alloc(Shown.LIMIT)])))).toBe('shown.size');
    for (const bad of ['../state', `${id}/..`, '', 'ABCDEF0123456789']) expect(s.find(bad)).toBeNull();
  });
  it('go with the words that they belong to, and after a day when nobody sent them', () => {
    const s = new Shown(join(dir, 'b')), [used, gone, fresh, old] = [0, 1, 2, 3].map(() => s.add(png).id);
    utimesSync(s.find(old)!.file, 1, 1);
    s.sweep(new Set([used]), new Set([gone, used]));
    expect(readdirSync(join(dir, 'b')).sort()).toEqual([used, fresh].map((x) => `${x}.png`).sort());
  });
  it('are told apart by their first bytes', () => {
    expect(kindOf(png)).toBe('png'); expect(kindOf(Buffer.from('<!doctype html><p>picture.png</p>'))).toBeNull(); expect(kindOf(Buffer.alloc(3))).toBeNull();
    expect(kindOf(Buffer.concat([Buffer.from('RIFF1234WEBP'), Buffer.alloc(8)]))).toBe('webp');
  });
});

describe('a picture from the web', () => {
  let server: Server, at = '';
  const near = { allowed: (a: string): boolean => a === '127.0.0.1' };
  beforeAll(async () => {
    server = createServer((q, r) => {
      if (q.url === '/a.png') r.end(png); else if (q.url === '/page') r.end('<!doctype html><p>A page</p>'); else if (q.url === '/on') { r.writeHead(302, { location: '/a.png' }); r.end(); } else if (q.url === '/round') { r.writeHead(302, { location: '/round' }); r.end(); }
      else if (q.url === '/in') { r.writeHead(302, { location: 'http://192.168.0.1/a.png' }); r.end(); } else if (q.url === '/file') { r.writeHead(302, { location: 'file:///c:/a.png' }); r.end(); } else if (q.url === '/slow') r.write('x'); else { r.writeHead(404); r.end(); }
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done)); at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => { server.closeAllConnections(); server.close(); });
  it('comes also when the address sends on', async () => { expect(await loadLink(`${at}/a.png`, near)).toEqual(png); expect(await loadLink(` ${at}/on `, near)).toEqual(png); });
  it('never comes out of the network of the person, on no step of the way', async () => {
    expect(await codeOf(() => loadLink(`${at}/a.png`))).toBe('shown.inner'); expect(await codeOf(() => loadLink(at.replace('127.0.0.1', 'localhost')))).toBe('shown.inner'); expect(await codeOf(() => loadLink(`${at}/in`, near))).toBe('shown.inner');
    for (const x of ['http://2130706433/a.png', 'http://[::1]/a.png', 'http://[::ffff:127.0.0.1]/a.png', 'http://0/a.png']) expect(await codeOf(() => loadLink(x)), x).toBe('shown.inner');
  });
  it('says what is wrong', async () => {
    expect(await codeOf(() => loadLink(`${at}/page`, near))).toBe('shown.page'); expect(await codeOf(() => loadLink(`${at}/none`, near))).toBe('shown.link'); expect(await codeOf(() => loadLink(`${at}/round`, near))).toBe('shown.link');
    expect(await codeOf(() => loadLink(`${at}/a.png`, { ...near, limit: 10 }))).toBe('shown.size'); expect(await codeOf(() => loadLink(`${at}/slow`, { ...near, ms: 200 }))).toBe('shown.slow');
    for (const x of ['picture', 'file:///c:/a.png', 'http://me:secret@example.com/a.png', `${at}/file`]) expect(await codeOf(() => loadLink(x, near)), x).toBe('shown.link');
  });
  it('knows which addresses are open to everybody', () => {
    for (const x of ['1.1.1.1', '172.32.0.1', '2606:4700::1111']) expect(isPublic(x), x).toBe(true);
    for (const x of ['10.1.2.3', '100.64.1.1', '127.9.9.9', '169.254.169.254', '172.16.0.1', '192.168.1.1', '0.0.0.0', '255.255.255.255', '::', '::1', 'fe80::1', 'fd00::1', '::ffff:8.8.8.8', '64:ff9b::a00:1', '2002:7f00:1::', '2001:db8::1', 'example.com']) expect(isPublic(x), x).toBe(false);
  });
});
