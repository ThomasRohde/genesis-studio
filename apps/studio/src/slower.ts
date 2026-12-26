import type { SceneDocument } from '@genesis/sdk';

/** Slower than this times the fastest picture of the scene is worth a word, if the picture took long enough to wait for. Things of the library cost what they must, so they may take more. */
const MUCH = 2.5, MUCH_READY = 4, LONG_MS = 4000, AGAIN_MS = 30_000;
interface Part { readonly label: string; readonly made: boolean; readonly code: unknown; readonly params: string }
interface Known { fastest: number; parts: ReadonlyMap<string, Part>; told: number }
export interface Drawn { readonly doc: SceneDocument; readonly codeOf: (generator: string) => unknown; /** Time to draw it, without the time to compile. */ readonly ms: number; /** Pixels times samples. */ readonly paths: number }

/** Knows how fast each scene once was, and says what came since then when it has become much slower. It draws nothing itself. */
export class Slower {
  private readonly scenes = new Map<string, Known>();
  private readonly now: () => number;
  constructor(now: () => number = Date.now) { this.now = now; }

  see({ doc, codeOf, ms, paths }: Drawn): string | null {
    const parts = new Map(doc.nodes.filter((n) => n.enabled !== false).map((n): [string, Part] => [n.id, { label: `${n.label ?? n.id} (${n.generator})`, made: n.generator.startsWith('made.'), code: codeOf(n.generator), params: JSON.stringify(n.params ?? {}) }]));
    const pace = ms / (paths / 1e6), before = this.scenes.get(doc.name);
    // Another scene under the same name, such as the next new one, begins again.
    if (!before || ![...before.parts.keys()].some((id) => parts.has(id)) || pace <= before.fastest) { this.scenes.set(doc.name, { fastest: pace, parts, told: -Infinity }); return null; }
    const times = pace / before.fastest;
    if (times < MUCH || ms < LONG_MS || this.now() - before.told < AGAIN_MS) return null;
    const other = [...parts].filter(([id, p]) => { const old = before.parts.get(id); return !old || old.code !== p.code || old.params !== p.params; }).map(([, p]) => p);
    if (!other.length || (times < MUCH_READY && !other.some((p) => p.made))) return null; // a warm card, another program or a closer camera, and no work for an agent
    before.told = this.now();
    // New code is the usual reason, so it stands first.
    const names = other.sort((a, b) => Number(b.made) - Number(a.made)).slice(0, 5).map((p) => p.label).join(', ');
    return `This scene has become ${times.toFixed(times < 10 ? 1 : 0)} times slower: drawing a million paths took ${(pace / 1000).toFixed(2)} s, and ${(before.fastest / 1000).toFixed(2)} s at its fastest. New or changed since then: ${names}. Repair this before you add anything, because the person waits and the graphics card gets hot. To find the cause, render with width 480 and samples 8, and switch one of them off in "edits": [{ "op": "update-node", "node": "…", "value": { "enabled": false } }]. In your own shaders a tighter box, fewer steps and fewer octaves of noise help the most. Of ready things take fewer.`;
  }
}
