import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { encodePng } from '../../packages/agent/src/png.ts';
import { decodePng, decodeStatistics, differencePng, encodeStatistics, judge, samePixels, statisticsOf, type Picture, type Statistics, type Verdict } from '../image.ts';
import { describeLattice, findLattice } from '../lattice.ts';
import { gpuLoad, LabBrowser, ROOT, type Patch } from '../lab.ts';
import type { PictureSpec } from '../lab/page.ts';
import { pool, report, type Report } from './report.ts';

const STORE = join(ROOT, 'tools/baselines'), OUT = join(ROOT, 'out/quality/visual');
const small = { width: 480, height: 270, samples: 64, denoise: 1.5 };
/** Each picture is small, quick and chosen to show something that the others hide. */
export const PICTURES: Readonly<Record<string, PictureSpec>> = {
  'calibration-still': { ...small, scene: 'calibration', time: 0 },
  'calibration-discs': { ...small, scene: 'calibration', time: 0, edits: [{ op: 'set-param', node: 'camera', param: 'targetZ', value: 32 }, { op: 'set-param', node: 'camera', param: 'distance', value: 330 }, { op: 'set-param', node: 'camera', param: 'elevation', value: 42 }] },
  'calibration-lens': { ...small, scene: 'calibration', time: 1.3, edits: [{ op: 'set-param', node: 'camera', param: 'fStop', value: 1.4 }, { op: 'set-param', node: 'camera', param: 'focusOffset', value: -40 }, { op: 'set-param', node: 'orb', param: 'turns', value: 8 }, { op: 'set-scene', value: { shutter: 1 } }] },
  'machine-heart': { width: 384, height: 216, samples: 32, denoise: 2.5, scene: 'perpetual-machine', shot: 'heart', time: 17 },
  'cathedral-fog': { width: 384, height: 216, samples: 32, denoise: 3.5, scene: 'infinite-cathedral', time: 2 },
  // Not calibration: its few objects around an implicit shape are path traced, also when a quick picture is asked for.
  'machine-preview': { ...small, scene: 'perpetual-machine', shot: 'hero', time: 7.5, mode: 'preview' },
};
/** Pictures whose name starts with `only`. */
const chosen = (only: string): [string, PictureSpec][] => Object.entries(PICTURES).filter(([name]) => name.startsWith(only));
const shoot = async (lab: LabBrowser, spec: PictureSpec, noise?: number): Promise<Picture> => {
  const { rgba } = await lab.run('picture', noise === undefined ? spec : { ...spec, noise });
  return { width: spec.width, height: spec.height, rgba: Buffer.from(rgba, 'base64'), text: {} };
};
const SEQUENCES = 6;
/**
 * Renders the picture with several random sequences, to learn what is picture and what is noise. The two sides of a
 * comparison use different sequences, because the test expects their noise to be independent.
 */
async function study(lab: LabBrowser, spec: PictureSpec, side: 'before' | 'after'): Promise<Statistics> {
  const all: Picture[] = [];
  for (let i = 0; i < SEQUENCES; i++) all.push(await shoot(lab, spec, i + (side === 'after' ? SEQUENCES : 0)));
  return statisticsOf(all);
}
const describe = (v: Verdict): string => (v.ok ? `same picture, other noise (${v.excess.toFixed(2)} of the limit)` : `CHANGED: ${v.kind} around ${v.at.join(', ')}, ${v.excess.toFixed(2)} × the limit, ${(v.area * 100).toFixed(1)}% of the picture stands out`);
const save = (name: string, data: Uint8Array): string => { mkdirSync(OUT, { recursive: true }); const file = join(OUT, name); writeFileSync(file, data); return relative(ROOT, file).replaceAll('\\', '/'); };

/** Stores what is rendered now as the reference. Open the pictures before you commit them. */
export async function acceptPictures(lab: LabBrowser, only = ''): Promise<Report> {
  const r = report('visual accept'), load = gpuLoad();
  mkdirSync(STORE, { recursive: true });
  for (const [name, spec] of chosen(only)) {
    const now = await shoot(lab, spec);
    const text = { Software: 'Genesis Studio', Source: lab.source, Spec: JSON.stringify(spec), Machine: `${load?.name ?? 'unknown GPU'}, driver ${load?.driver ?? '?'}, Chrome ${lab.chrome}` };
    writeFileSync(join(STORE, `${name}.png`), encodePng(now.width, now.height, now.rgba, text));
    writeFileSync(join(STORE, `${name}.stats`), encodeStatistics(await study(lab, spec, 'before')));
    r.notes.push(`tools/baselines/${name}.png`);
    const grid = findLattice(now); if (!grid.ok) r.notes.push(`LOOK CLOSELY at ${name}: it has ${describeLattice(grid)}`);
  }
  return r;
}

/** Compares with the stored references, or with what another revision renders now on the same GPU. */
export async function checkPictures(lab: LabBrowser, against?: LabBrowser, only = ''): Promise<Report> {
  const r = report('visual');
  for (const [name, spec] of chosen(only)) {
    const file = join(STORE, `${name}.png`);
    if (!against && !existsSync(file)) { r.failures.push(`${name} has no reference. Look at the picture, then run: node tools/quality.ts visual --accept`); continue; }
    const before = against ? await shoot(against, spec) : decodePng(readFileSync(file));
    if (!against && before.text['Spec'] !== JSON.stringify(spec)) { r.failures.push(`${name} was stored with other settings. Accept it again`); continue; }
    const now = await shoot(lab, spec);
    // A reference may have been accepted with a grid. That is said each time, but only a new grid is a failure.
    const grid = findLattice(now); if (!grid.ok) (findLattice(before).ok ? r.failures : r.notes).push(`${name} has ${describeLattice(grid)}`);
    if (samePixels(before, now)) { r.notes.push(`${name}: identical`); continue; }
    const v = judge(against ? await study(against, spec, 'before') : decodeStatistics(readFileSync(join(STORE, `${name}.stats`))), await study(lab, spec, 'after')), line = `${name}: ${describe(v)}`;
    if (v.ok) r.notes.push(line);
    else r.failures.push(`${line}\n    before, after, difference: ${save(`${name}.png`, differencePng(before, now))}`);
  }
  return r;
}

interface Fault { readonly name: string; readonly picture: keyof typeof PICTURES & string; readonly patches?: readonly Patch[]; readonly edits?: PictureSpec['edits']; /** Multiplies the value that the scene has now, so that the fault keeps its size when the scene changes. */ readonly scale?: { readonly node: string; readonly param: string; readonly by: number }; /** A change that must be accepted. */ readonly harmless?: boolean }
const kernel = 'packages/render/src/pathtracer.wgsl.ts';
const param = (node: string, name: string, value: number): NonNullable<PictureSpec['edits']> => [{ op: 'set-param', node, param: name, value }];
/** Small faults of the kind that slip through a review. Each one must be caught, and the harmless ones must not. */
const FAULTS: readonly Fault[] = [
  { name: 'key light 2% brighter', picture: 'calibration-still', scale: { node: 'light', param: 'key', by: 1.02 } },
  { name: 'gyroid wall 15% thicker', picture: 'calibration-still', scale: { node: 'orb', param: 'wall', by: 1.15 } },
  { name: 'lens half a stop slower', picture: 'calibration-lens', edits: param('camera', 'fStop', 1.7) },
  { name: 'shutter at three quarters', picture: 'calibration-lens', edits: [{ op: 'set-scene', value: { shutter: 0.75 } }] },
  { name: 'no Fresnel rise at grazing angles', picture: 'calibration-still', patches: [{ file: kernel, find: 'var f = l.f0 + (1.0 - l.f0) * pow5(1.0 - c);', replace: 'var f = l.f0;' }] },
  { name: 'oxide film 5% thicker', picture: 'calibration-still', patches: [{ file: 'packages/render/src/film.wgsl.ts', find: 'let opd = 2.0 * eta2 * thickness * cos2;', replace: 'let opd = 2.1 * eta2 * thickness * cos2;' }] },
  { name: 'denoiser three times stronger', picture: 'calibration-discs', patches: [{ file: 'packages/render/src/post.ts', find: 'let sigma = u.strength * sqrt(', replace: 'let sigma = 3.0 * u.strength * sqrt(' }] },
  { name: 'Geneva stripes without their fan', picture: 'calibration-discs', patches: [{ file: 'packages/library/src/surface/finishes.ts', find: 'let t = across * cos(f * 1.1) + along * sin(f * 1.1);', replace: 'let t = across;' }] },
  { name: 'wave 3% higher', picture: 'machine-heart', scale: { node: 'wave', param: 'lift', by: 1.03 } },
  { name: 'fog 10% denser', picture: 'cathedral-fog', scale: { node: 'light', param: 'air', by: 1.1 } },
  { name: 'cathedral ribs 10% thicker', picture: 'cathedral-fog', scale: { node: 'halls', param: 'rib', by: 1.1 } },
  { name: 'denoiser blind to the lens', picture: 'calibration-lens', patches: [{ file: 'packages/render/src/post.ts', find: 'let disc = select(', replace: 'let disc = 0.0 * select(' }] },
  { name: 'light weights that do not add up', picture: 'calibration-still', patches: [{ file: kernel, find: '(pl / (pl * pl + pb * pb))', replace: '(1.0 / (pl + pb))' }] },
  { name: 'other random numbers', harmless: true, picture: 'calibration-still', patches: [{ file: kernel, find: 'dim * 0x9e3779b9u', replace: 'dim * 0x9e3779b1u' }] },
  { name: 'other random numbers in the machine', harmless: true, picture: 'machine-heart', patches: [{ file: kernel, find: 'dim * 0x9e3779b9u', replace: 'dim * 0x9e3779b1u' }] },
  { name: 'other random numbers in fog', harmless: true, picture: 'cathedral-fog', patches: [{ file: kernel, find: 'dim * 0x9e3779b9u', replace: 'dim * 0x9e3779b1u' }] },
  { name: 'other random numbers through the lens', harmless: true, picture: 'calibration-lens', patches: [{ file: kernel, find: 'dim * 0x9e3779b9u', replace: 'dim * 0x9e3779b1u' }] },
];

/** Plants known faults in copies of the sources and checks that the comparison notices each of them. */
export async function provePictures(clean: LabBrowser, rev?: string, only = ''): Promise<Report> {
  const r = report('visual prove'), studied = new Map<string, Promise<Statistics>>();
  const reference = (name: string): Promise<Statistics> => { if (!studied.has(name)) studied.set(name, study(clean, PICTURES[name], 'before')); return studied.get(name)!; };
  await pool(FAULTS.filter((f) => f.picture.startsWith(only)), 3, async (f) => {
    const spec = PICTURES[f.picture];
    let lab = clean;
    try {
      if (f.patches) lab = await LabBrowser.open({ ...(rev ? { rev } : {}), patches: f.patches });
      const scaled = f.scale ? param(f.scale.node, f.scale.param, f.scale.by * (await lab.run('value', { scene: spec.scene, node: f.scale.node, param: f.scale.param }))) : [];
      const v = judge(await reference(f.picture), await study(lab, { ...spec, edits: [...(spec.edits ?? []), ...(f.edits ?? []), ...scaled] }, 'after'));
      if (v.ok === (f.harmless ?? false)) r.notes.push(`${f.harmless ? 'accepted' : 'caught'}: ${f.name} (${v.kind}, ${v.excess.toFixed(2)} × the limit)`);
      else r.failures.push(`${f.harmless ? 'FALSE ALARM' : 'MISSED'}: ${f.name}. ${describe(v)}`);
    } catch (e) { r.failures.push(`${f.name}: ${e instanceof Error ? e.message : String(e)}`); } finally { if (lab !== clean) await lab.close(); }
  });
  return r;
}
