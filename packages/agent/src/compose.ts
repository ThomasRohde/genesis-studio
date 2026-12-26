import { lstatSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Instrument, Note } from '@genesis/sound';
import { GenesisError } from '@genesis/sdk';
import { hashOf } from './source.ts';

const note = (beat: number, beats: number, pitch: number, level: number, pan: number): Note => ({ beat, beats, pitch, level, pan });
const motif = [note(0, 3, 50, 0.6, -0.25), note(0.5, 1, 69, 0.85, 0.2), note(1.75, 0.7, 65, 0.5, 0.4), note(2.5, 2, 64, 0.8, 0.15),
  note(3, 3, 46, 0.45, -0.3), note(4, 2.5, 62, 0.7, 0.15), note(4.5, 2.5, 57, 0.56, -0.1)];
const fail = (): never => { throw new GenesisError({ code: 'sound.exists', severity: 'error', message: 'This score already exists or its folder is in use. Open it in Sound.' }); };
interface Start { scene: string; instrument: Instrument; tempo: number; notes?: Note[] | undefined }

/** Only typed values from the command. The score is ordinary, editable scene code. */
function music({ scene, instrument, tempo, notes = motif }: Start): string {
  const attack = { glass: 0.008, felt: 0.012, organ: 0.08, bowed: 0.23 }[instrument];
  return `import { defineMix, definePhrase, defineRoom, defineSoundtrack } from '@genesis/sound';

const theme = definePhrase({
  id: 'theme', title: 'Theme', instrument: ${JSON.stringify(instrument)},
  values: { tempo: ${tempo}, attack: ${attack}, release: 1.8, colour: 0.48, level: 0.45 },
  notes: [
    ${notes.map((n) => JSON.stringify(n)).join(',\n    ')},
  ],
});
const room = defineRoom({ id: 'room', title: 'Room', values: { decay: 2.6, amount: 0.25 } });
const mix = defineMix({ id: 'mix', title: 'Mix', values: { level: 0.8, distance: 0 } });

export default defineSoundtrack({ scene: ${JSON.stringify(scene)}, title: 'Theme', sounds: [theme], room, mix });
`;
}
function folder(root: string, scene: string): string {
  const base = join(root, 'scenes'), sound = join(base, 'sound');
  if (!/^[a-z0-9-]+$/.test(scene) || !lstatSync(base).isDirectory() || !lstatSync(sound).isDirectory()) fail();
  return join(sound, scene);
}
export function compose(root: string, draft: Start): string {
  const dir = folder(root, draft.scene), text = music(draft);
  if (lstatSync(dir, { throwIfNoEntry: false })) fail();
  mkdirSync(dir);
  try { writeFileSync(join(dir, 'index.ts'), text, { flag: 'wx', flush: true }); }
  catch (e) { if (!readdirSync(dir).length) rmdirSync(dir); throw e; }
  return hashOf(text);
}
/** Keep anything edited, replaced, extended or moved after the first command. */
export function uncompose(root: string, scene: string, hash: string): boolean {
  const dir = folder(root, scene), path = join(dir, 'index.ts');
  if (!lstatSync(dir).isDirectory() || readdirSync(dir).length !== 1 || !lstatSync(path).isFile() || hashOf(readFileSync(path, 'utf8')) !== hash) return false;
  rmSync(path); rmdirSync(dir);
  return true;
}
