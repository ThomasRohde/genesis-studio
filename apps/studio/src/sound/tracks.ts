import type { Soundtrack } from '@genesis/sound';
import { reasonOf } from '../reason.ts';

const code = import.meta.glob<{ default?: Soundtrack }>('../../../../scenes/sound/*/index.ts');
interface Store { all: ReadonlyMap<string, Soundtrack>; broken: ReadonlyMap<string, string>; round: number; readonly listeners: Set<() => void> }
// As with the scenes, the store outlives a hot reload, so that everybody hears about new sound code.
const store: Store = (import.meta.hot?.data as { store?: Store } | undefined)?.store ?? { all: new Map(), broken: new Map(), round: 0, listeners: new Set() };
if (import.meta.hot) {
  import.meta.hot.data['store'] = store;
  import.meta.hot.accept(() => { for (const f of store.listeners) f(); });
}
const sceneOf = (path: string): string => path.split('/').at(-2)!;
async function load(): Promise<void> {
  const began = performance.now(), round = ++store.round, all = new Map<string, Soundtrack>(), broken = new Map<string, string>();
  await Promise.all(Object.entries(code).map(async ([path, open]) => {
    try { const t = (await open()).default; if (t && Array.isArray(t.sounds)) all.set(sceneOf(path), { ...t, scene: sceneOf(path) }); else broken.set(sceneOf(path), 'index.ts has no soundtrack as its default export'); } catch (e) { const r = await reasonOf(e, began); broken.set(sceneOf(path), [r.where, r.message].filter(Boolean).join(': ')); }
  }));
  if (round === store.round) { store.all = all; store.broken = broken; }
}
await load();
export const trackOf = (scene: string): Soundtrack | null => store.all.get(scene) ?? null;
export const brokenTrack = (scene: string): string | null => store.broken.get(scene) ?? null;
export const onTracks = (f: () => void): (() => void) => { store.listeners.add(f); return () => { store.listeners.delete(f); }; };
