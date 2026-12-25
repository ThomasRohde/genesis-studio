import { createHash, createPublicKey, generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { RELEASE_KEY } from '../src/release-key.ts';
import { allowed, isNewer, isSigned, matches, readRelease } from '../src/update.ts';

const dir = mkdtempSync(join(tmpdir(), 'genesis-update-')), file = join(dir, 'setup.exe'), body = Buffer.from('an installer'); writeFileSync(file, body);
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const pair = (): { half: string; sign: (b: Buffer) => string } => { const k = generateKeyPairSync('ed25519'); return { half: k.publicKey.export({ format: 'der', type: 'spki' }).toString('base64'), sign: (b) => sign(null, b, k.privateKey).toString('base64') }; };
const good = { version: '1.10.0', file: 'Genesis-Studio-Setup-1.10.0.exe', size: body.length, sha512: createHash('sha512').update(body).digest('hex'), notes: 'x' }, bytes = (x: object): Buffer => Buffer.from(JSON.stringify(x));

describe('a release', () => {
  it('has a key that is whole, and only its public half', () => { const k = createPublicKey({ key: Buffer.from(RELEASE_KEY, 'base64'), format: 'der', type: 'spki' }); expect([k.type, k.asymmetricKeyType, k.export({ format: 'der', type: 'spki' }).toString('base64')]).toEqual(['public', 'ed25519', RELEASE_KEY]); });
  it('is new only with a higher version', () => { expect([isNewer('1.10.0', '1.9.9'), isNewer('1.9.9', '1.9.9'), isNewer('1.9.8', '1.9.9'), isNewer('2.0.0-x', '1.0.0'), isNewer('', '1.0.0')]).toEqual([true, false, false, false, false]); });
  it('must describe its own file', () => { expect(readRelease(bytes(good))).toEqual(good); for (const bad of [{ file: '../../evil.exe' }, { file: 'Genesis-Studio-Setup-1.9.0.exe' }, { version: '1' }, { size: 0 }, { size: 1e12 }, { sha512: 'aa' }]) expect(() => readRelease(bytes({ ...good, ...bad }))).toThrow(); });
  it('counts only with the signature of the owner', () => {
    const owner = pair(), other = pair(), b = bytes(good);
    expect(isSigned(b, owner.sign(b), owner.half)).toBe(true);
    expect([isSigned(b, other.sign(b), owner.half), isSigned(bytes({ ...good, size: 1 }), owner.sign(b), owner.half), isSigned(b, '', owner.half), isSigned(b, owner.sign(b), ''), isSigned(b, 'x'.repeat(88), owner.half)]).toEqual([false, false, false, false, false]);
  });
  it('refuses a damaged or exchanged file', async () => { expect(await matches(file, good)).toBe(true); expect(await matches(file, { ...good, sha512: 'a'.repeat(128) })).toBe(false); writeFileSync(file, 'an installeR'); expect(await matches(file, good)).toBe(false); });
  it('comes from GitHub only', () => { expect(['https://github.com/a/b', 'https://release-assets.githubusercontent.com/x'].map(allowed)).toEqual([true, true]); expect(['http://github.com/a', 'https://github.com.evil.dk/a', 'https://evilgithubusercontent.com/a', 'https://github.com:444/a', 'https://a@github.com/', 'file:///c:/a', 'x'].map(allowed)).toEqual(Array(7).fill(false)); });
});
