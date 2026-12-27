import { GenesisError, type SceneDocument } from '@genesis/sdk';
import { inProject, reasonOf } from './reason.ts';

const code = import.meta.glob<{ default?: unknown }>('../../../scenes/*.scene.ts');
// Never bundle a personal project in the public site, even when building from a working studio.
const saved = import.meta.env.MODE === 'pages' ? {} : import.meta.glob<{ default?: unknown }>('../../../scenes/saved/*.scene.json');
interface Found { readonly document: SceneDocument; readonly saved: boolean }
export interface BrokenScene { readonly path: string; readonly reason: string }
interface Store { all: ReadonlyMap<string, Found>; broken: readonly BrokenScene[]; round: number; readonly listeners: Set<() => void> }
// Hot reload runs this file again. The store outlives it, so that everybody who imported the first copy sees the new scenes.
const store: Store = (import.meta.hot?.data as { store?: Store } | undefined)?.store ?? { all: new Map(), broken: [], round: 0, listeners: new Set() };
if (import.meta.hot) {
  import.meta.hot.data['store'] = store;
  import.meta.hot.accept(() => { for (const f of store.listeners) f(); });
}

const isScene = (d: unknown): d is SceneDocument => typeof d === 'object' && d !== null && typeof (d as SceneDocument).name === 'string' && Array.isArray((d as SceneDocument).nodes);
/** Every file loads on its own. A half-written one is left out, and the others stay usable. */
async function load(): Promise<void> {
  const began = performance.now(), round = ++store.round, all = new Map<string, Found>(), broken: BrokenScene[] = [];
  const files = [...Object.entries(code).map(([path, open]) => ({ path, open, saved: false })), ...Object.entries(saved).map(([path, open]) => ({ path, open, saved: true }))];
  const read = await Promise.all(files.map(async (f) => { try { return { ...f, document: (await f.open()).default }; } catch (e) { const r = await reasonOf(e, began, inProject(f.path)); return { ...f, reason: r.where === r.path ? r.message : `${r.message} (line ${r.where.split(':').pop()})` }; } }));
  for (const f of read) {
    if ('document' in f && isScene(f.document)) all.set(f.document.name, { document: f.document, saved: f.saved });
    else broken.push({ path: inProject(f.path), reason: 'reason' in f ? f.reason : 'it has no scene as its default export' });
  }
  // A later change has already started another round.
  if (round === store.round) { store.all = all; store.broken = broken; }
}
await load();

export interface SceneListing { name: string; title: string; description?: string }
const listing = (d: SceneDocument): SceneListing => ({ name: d.name, title: d.title, ...(d.description ? { description: d.description } : {}) });
/** The scenes that the studio shows first, in this order. */
const SHOWN = ['perpetual-machine', 'infinite-cathedral', 'light-laboratory', 'perfect-order', 'world-engine', 'emergence', 'liquid-alchemy'];
/** Other cuts of the same scenes, and one for judging materials and light. */
const MORE = new Set(['emergence-lit-heart', 'emergence-vertical', 'perpetual-machine-vertical', 'calibration']);
/** Splits scenes from source into those to look at and the rest. What the person or an agent wrote comes first. */
export function sorted(scenes: readonly SceneListing[]): { main: SceneListing[]; more: SceneListing[] } {
  return { main: scenes.filter((x) => !MORE.has(x.name)).sort((a, b) => SHOWN.indexOf(a.name) - SHOWN.indexOf(b.name)), more: scenes.filter((x) => MORE.has(x.name)) };
}
export const listScenes = (): SceneListing[] => [...store.all.values()].map((x) => listing(x.document)).sort((a, b) => a.name.localeCompare(b.name));
export const brokenScenes = (): readonly BrokenScene[] => store.broken;
export const isSaved = (name: string): boolean => store.all.get(name)?.saved ?? false;
export function findScene(name: string): SceneDocument {
  const d = store.all.get(name)?.document;
  if (d) return d;
  const b = store.broken.find((x) => x.path.split('/').pop()!.startsWith(`${name}.scene.`));
  if (b) throw new GenesisError({ severity: 'error', code: 'scene.broken', message: `${b.path} cannot be read: ${b.reason}`, hint: 'repair the file, then try again' });
  throw new GenesisError({ severity: 'error', code: 'scene.unknown', message: `there is no scene "${name}"`, hint: `scenes: ${[...store.all.keys()].join(', ')}` });
}
/** Called after a scene file changed on disk. */
export function onScenes(f: () => void): () => void { store.listeners.add(f); return () => { store.listeners.delete(f); }; }
