import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { isSigned, MANIFEST, readRelease, SIGNATURE } from '../src/update.ts';
import { RELEASE_KEY } from '../src/release-key.ts';

/**
 * The key of the releases. Only the owner of the project runs this.
 *   node build/sign.ts key                      makes the pair, once. The private half stays in the home folder
 *   node build/sign.ts release ["what is new"]  writes update.json and its signature next to the installer
 */
const [, , what, notes = ''] = process.argv, ROOT = resolve(import.meta.dirname, '../../..'), file = process.env['GENESIS_RELEASE_KEY'] ?? join(homedir(), '.genesis-studio-release', 'private-key.pem');
if (!relative(ROOT, file).startsWith('..') && !/^[a-z]:/i.test(relative(ROOT, file))) throw new Error('the private key must not lie in the project');
if (what === 'key') {
  if (existsSync(file)) throw new Error(`there is a key already in ${file}. A second one would cut off everybody who has the app`);
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, privateKey.export({ format: 'pem', type: 'pkcs8' }), { mode: 0o600, flag: 'wx' });
  console.log(`The private key is in ${file}. Keep a copy of it in a safe place, such as a password manager, and give it to nobody.\nThis is the public half, for apps/desktop/src/release-key.ts:\n${publicKey.export({ format: 'der', type: 'spki' }).toString('base64')}`);
} else if (what === 'release') {
  const { version } = JSON.parse(readFileSync(join(import.meta.dirname, '../package.json'), 'utf8')) as { version: string }, dir = process.env['GENESIS_RELEASE_FOLDER'] ?? join(ROOT, 'out/installer/release'), name = `Genesis-Studio-Setup-${version}.exe`, installer = join(dir, name);
  const key = createPrivateKey(readFileSync(file)), half = createPublicKey(key).export({ format: 'der', type: 'spki' }).toString('base64');
  if (half !== RELEASE_KEY && !process.env['GENESIS_RELEASE_KEY']) throw new Error('src/release-key.ts has another public key, so no app would accept this release');
  const bytes = Buffer.from(JSON.stringify({ version, file: name, size: statSync(installer).size, sha512: createHash('sha512').update(readFileSync(installer)).digest('hex'), notes }, null, 2)), signature = sign(null, bytes, key).toString('base64');
  readRelease(bytes); if (!isSigned(bytes, signature, half)) throw new Error('the signature does not fit');
  writeFileSync(join(dir, MANIFEST), bytes); writeFileSync(join(dir, SIGNATURE), signature);
  console.log(`${MANIFEST} and ${SIGNATURE} are in ${dir}. Upload both with ${name} to the release v${version}.`);
} else { console.error('node build/sign.ts key | release ["what is new"]'); process.exitCode = 2; }
