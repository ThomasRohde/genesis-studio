import { it, expect, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, writeFileSync, utimesSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { forgetAuditions, holdAudio, offerAudition, trimAudio } from '../src/mix-cache.ts';
import { removeFolder } from '../src/remove.ts';

mkdirSync('out', { recursive: true });
const root = mkdtempSync('out/test-sound-space-');
afterEach(() => { forgetAuditions('one'); forgetAuditions('two'); removeFolder(root); });
it('bounds scores and auditions but protects active decodes, both comparisons, masters and unknown files', () => {
  const f = (name: string, seconds = 100) => {
    const file = join(root, name);
    writeFileSync(file, '0123456789');
    utimesSync(file, 100, seconds);
    return file;
  };
  const score = (i: number) => { const name = i.toString().padStart(64, '0') + '.f32'; f(name + '.sha256'); return f(name, i + 10); };
  const old = score(1), kept = score(2), latest = score(3), alien = f('own.wav');
  const release = holdAudio(kept);
  trimAudio(root, 'scores', { bytes: 20, age: Infinity });
  expect([old, old + '.sha256', kept, latest, alien].map(existsSync)).toEqual([false, false, true, true, true]);
  release();
  const wav = (i: number) => { const name = 'mix-' + i.toString().padStart(24, 'a') + '.wav'; f(name + '.mix.json'); return f(name); };
  const first = wav(1), a = wav(2), b = wav(3), c = wav(4);
  offerAudition('one', 'old', first); offerAudition('one', 'baseline', a); offerAudition('one', 'new', b);
  offerAudition('two', 'solo', c);
  trimAudio(root, 'auditions', { bytes: 10, age: 1 });
  expect([first, first + '.mix.json', a, b, c, alien].map(existsSync)).toEqual([false, false, true, true, true, true]);
  forgetAuditions('one');
  trimAudio(root, 'auditions', { bytes: 1000, age: 1 });
  expect([a, b, c].map(existsSync)).toEqual([false, false, true]);
});
