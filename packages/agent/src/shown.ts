import { randomBytes } from 'node:crypto';
import { lookup as resolveName, type LookupAddress } from 'node:dns';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { request as plainRequest, type IncomingMessage } from 'node:http';
import { request as safeRequest } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { join } from 'node:path';
import { GenesisError } from '@genesis/sdk';

/**
 * Pictures that the person shows to the agent. They are for looking at only. They lie beside the work and not in the project,
 * so no scene, no saved project and no web page ever holds one, and they go when the words that they belong to go.
 */
const fail = (code: string, message: string, hint?: string): GenesisError => new GenesisError({ severity: 'error', code, message, ...(hint ? { hint } : {}) });
const ID = /^[a-f0-9]{16}$/, DAY = 24 * 3600_000;
/** What the first bytes say. The name of a file and the word of a server count for nothing. */
export function kindOf(b: Uint8Array): 'png' | 'jpeg' | 'webp' | 'gif' | 'avif' | null {
  const text = (from: number, to: number): string => String.fromCharCode(...b.subarray(from, to));
  if (b.length < 16) return null;
  if (b[0] === 0x89 && text(1, 4) === 'PNG') return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return 'webp';
  if (/^GIF8[79]a$/.test(text(0, 6))) return 'gif';
  if (text(4, 8) === 'ftyp' && /^avi[fs]$/.test(text(8, 12))) return 'avif';
  return null;
}

export class Shown {
  /** The page makes each picture small and writes it anew, so what arrives here is never large and says nothing about a camera or a place. */
  static readonly LIMIT = 8 << 20;
  private readonly dir: string;
  constructor(dir: string) { this.dir = dir; }
  /** Where a picture lies, or null when it is gone. */
  find(id: string): { readonly file: string; readonly type: 'image/png' | 'image/jpeg' } | null {
    if (!ID.test(id)) return null;
    for (const [end, type] of [['png', 'image/png'], ['jpg', 'image/jpeg']] as const) { const file = join(this.dir, `${id}.${end}`); if (existsSync(file)) return { file, type }; }
    return null;
  }
  read(id: string): { readonly bytes: Buffer; readonly type: string } | null { const f = this.find(id); return f && { bytes: readFileSync(f.file), type: f.type }; }
  add(bytes: Uint8Array): { readonly id: string } {
    const kind = kindOf(bytes);
    if (kind !== 'png' && kind !== 'jpeg') throw fail('shown.kind', 'this is not a picture that an agent can see', 'use a PNG or a JPEG');
    if (bytes.length > Shown.LIMIT) throw fail('shown.size', `the picture has more than ${Shown.LIMIT >> 20} MB`);
    const id = randomBytes(8).toString('hex'), file = join(this.dir, `${id}.${kind === 'png' ? 'png' : 'jpg'}`);
    mkdirSync(this.dir, { recursive: true }); writeFileSync(`${file}.new`, bytes); renameSync(`${file}.new`, file);
    return { id };
  }
  /** Removes what nothing names any more. A picture that nobody has sent yet may lie beside half a sentence, so it gets a day, unless it is one of `gone`. */
  sweep(used: ReadonlySet<string>, gone: ReadonlySet<string> = new Set()): void {
    if (!existsSync(this.dir)) return;
    for (const f of readdirSync(this.dir)) {
      const id = f.split('.')[0], file = join(this.dir, f);
      if (used.has(id)) continue;
      try { if (gone.has(id) || Date.now() - statSync(file).mtimeMs > DAY) rmSync(file, { force: true }); } catch { /* It is open somewhere and goes next time. */ }
    }
  }
}

// ------------------------------------------------------------------ a picture from the web
const inner = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]] as const) inner.addSubnet(net, bits, 'ipv4');
// Inside the public range: tunnels that can lead to an inner address, and addresses for examples.
for (const [net, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]] as const) inner.addSubnet(net, bits, 'ipv6');
const outer = new BlockList(); outer.addSubnet('2000::', 3, 'ipv6');
/** Whether an address belongs to the open internet, and not to this computer or to the network that it stands in. */
export const isPublic = (address: string): boolean => { const v = isIP(address); return v === 4 ? !inner.check(address, 'ipv4') : v === 6 && outer.check(address, 'ipv6') && !inner.check(address, 'ipv6'); };

const INNER = (): GenesisError => fail('shown.inner', 'this address leads into your own network and not to the web', 'save the picture and add it as a file');
/** Checks the very addresses that the connection then uses, so that a name cannot answer twice in two ways. */
const lookupPublic = (allowed: (address: string) => boolean): LookupFunction => (host, options, done) => {
  resolveName(host, { ...options, all: true }, (e, found) => {
    const all = (found ?? []) as LookupAddress[];
    if (e || all.length === 0) { done(e ?? fail('shown.link', 'nothing answers at this address') as never, '', 4); return; }
    if (!all.every((a) => allowed(a.address))) { done(INNER() as never, '', 4); return; }
    if ((options as { all?: boolean }).all) (done as unknown as (e: null, list: LookupAddress[]) => void)(null, all); else done(null, all[0].address, all[0].family);
  });
};
export interface LinkRules { readonly allowed?: (address: string) => boolean; readonly limit?: number; readonly ms?: number }
/** Loads a picture from the web. Every step of the way is checked, because an address can send on to another one. */
export async function loadLink(given: string, { allowed = isPublic, limit = 30 << 20, ms = 20_000 }: LinkRules = {}): Promise<Buffer> {
  const end = AbortSignal.timeout(ms);
  let url: URL;
  try { url = new URL(given.trim()); } catch { throw fail('shown.link', 'this is not a web address', 'it begins with https://'); }
  try {
    for (let hop = 0; hop < 5; hop++) {
      if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) throw fail('shown.link', 'this is not the web address of a picture', 'it begins with https://');
      // A number in place of a name is never looked up, so it is checked here.
      const host = url.hostname.replace(/^\[|\]$/g, '');
      if (isIP(host) && !allowed(host)) throw INNER();
      const r = await new Promise<IncomingMessage>((yes, no) => { (url.protocol === 'https:' ? safeRequest : plainRequest)(url, { lookup: lookupPublic(allowed), signal: end, agent: false, headers: { accept: 'image/png,image/jpeg,image/webp,image/avif,image/gif', 'user-agent': 'Mozilla/5.0 (compatible; GenesisStudio)' } }, yes).on('error', no).end(); });
      const status = r.statusCode ?? 0, to = r.headers.location;
      if (status >= 300 && status < 400 && to) { r.destroy(); url = new URL(to, url); continue; }
      if (status !== 200) { r.destroy(); throw fail('shown.link', status === 401 || status === 403 ? 'this site does not give the picture away' : status === 404 || status === 410 ? 'there is no picture at this address any more' : `the site answered with ${status}`, 'save the picture and add it as a file, or paste it'); }
      const parts: Buffer[] = []; let size = 0;
      for await (const c of r) { size += (c as Buffer).length; if (size > limit) { r.destroy(); throw fail('shown.size', `the picture has more than ${limit >> 20} MB`); } parts.push(c as Buffer); }
      const all = Buffer.concat(parts);
      if (!kindOf(all)) throw fail('shown.page', /^\s*(<!doctype|<html|<\?xml|<svg)/i.test(all.toString('utf8', 0, 200)) ? 'this address leads to a page and not to a picture' : 'what lies at this address is not a picture', 'copy the address of the picture itself, or paste the picture');
      return all;
    }
    throw fail('shown.link', 'this address sends on from one to the next without an end');
  } catch (e) {
    if (e instanceof GenesisError) throw e;
    if (end.aborted) throw fail('shown.slow', `the site did not send the picture within ${ms / 1000} s`);
    throw fail('shown.link', 'nothing answers at this address', 'look whether it is complete');
  }
}
