import { GenesisError, type SceneDocument } from '@genesis/sdk';

const code = import.meta.glob<{ default: SceneDocument }>('../../../scenes/*.scene.ts', { eager: true });
const saved = import.meta.glob<{ default: SceneDocument }>('../../../scenes/saved/*.scene.json', { eager: true });
interface Store { readonly all: Map<string, { document: SceneDocument; saved: boolean }>; readonly listeners: Set<() => void> }
// Hot reload runs this file again. The store outlives it, so that everybody who imported the first copy sees the new scenes.
const store: Store = (import.meta.hot?.data as { store?: Store } | undefined)?.store ?? { all: new Map(), listeners: new Set() };
store.all.clear();
for (const [from, isSaved] of [[code, false], [saved, true]] as const) for (const m of Object.values(from)) store.all.set(m.default.name, { document: m.default, saved: isSaved });
if (import.meta.hot) {
  import.meta.hot.data['store'] = store;
  import.meta.hot.accept(() => { for (const f of store.listeners) f(); });
}

export interface SceneListing { name: string; title: string; description?: string }
const listing = (d: SceneDocument): SceneListing => ({ name: d.name, title: d.title, ...(d.description ? { description: d.description } : {}) });
export const listScenes = (): SceneListing[] => [...store.all.values()].map((x) => listing(x.document)).sort((a, b) => a.name.localeCompare(b.name));
export const isSaved = (name: string): boolean => store.all.get(name)?.saved ?? false;
export function findScene(name: string): SceneDocument {
  const d = store.all.get(name)?.document;
  if (!d) throw new GenesisError({ severity: 'error', code: 'scene.unknown', message: `there is no scene "${name}"`, hint: `scenes: ${[...store.all.keys()].join(', ')}` });
  return d;
}
/** Called after a scene file changed on disk. */
export function onScenes(f: () => void): () => void { store.listeners.add(f); return () => { store.listeners.delete(f); }; }
