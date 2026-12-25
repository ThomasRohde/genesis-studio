import type { Grade, NodeRef, ParamTrack, ParamValue, SceneDocument, SceneEdit, SceneNode, Shot } from '@genesis/sdk';

/**
 * What differs between two versions of a scene, place by place. A place is the smallest thing that a person can call their
 * own and that can be taken back alone. Nothing here touches files or the page, so the host and the studio use the same rules.
 *
 *   gear.teeth     a setting, with its fixed value and its keys, because keys win over the value
 *   gear           everything else about a node: whether it exists, its generator, name, inputs, seed and switch
 *   ~shots ~output the list of shots, and what makes up the picture
 *   ~grade.bloom ~scene.fps
 */
export interface Change { readonly place: string; readonly was: unknown; readonly now: unknown }
interface Setting { readonly value?: ParamValue; readonly track?: ParamTrack }
type Rest = Omit<SceneNode, 'id' | 'params'>;
const SCENE = ['name', 'title', 'description', 'seed', 'duration', 'fps', 'loop', 'shutter', 'metresPerUnit', 'aspect'] as const;
const FIELDS = ['generator', 'label', 'inputs', 'seed', 'enabled'] as const;

/** Text that is the same for equal values, whatever the order of their keys. */
const text = (x: unknown): string => JSON.stringify(x, (_k, v: unknown) => (v !== null && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, y]) => y !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))) : v)) ?? 'null';
export const same = (a: unknown, b: unknown): boolean => a === b || text(a ?? null) === text(b ?? null);
const rest = (n: SceneNode): Rest => Object.fromEntries(FIELDS.flatMap((k) => (n[k] === undefined ? [] : [[k, n[k]]]))) as unknown as Rest;

/** Every place of a document with its value. */
function places(d: SceneDocument): Map<string, unknown> {
  const all = new Map<string, unknown>();
  for (const n of d.nodes) { all.set(n.id, rest(n)); for (const [k, value] of Object.entries(n.params ?? {})) all.set(`${n.id}.${k}`, { value } satisfies Setting); }
  for (const t of d.tracks ?? []) { const at = `${t.node}.${t.param}`; all.set(at, { ...(all.get(at) as Setting | undefined), track: t } satisfies Setting); }
  all.set('~shots', d.shots); all.set('~output', d.output);
  for (const [k, v] of Object.entries(d.grade)) all.set(`~grade.${k}`, v);
  for (const k of SCENE) if (d[k] !== undefined) all.set(`~scene.${k}`, d[k]);
  return all;
}
export function changesOf(a: SceneDocument, b: SceneDocument): Change[] {
  if (a === b) return [];
  const was = places(a), now = places(b);
  return [...new Set([...now.keys(), ...was.keys()])].flatMap((place) => (same(was.get(place), now.get(place)) ? [] : [{ place, was: was.get(place) ?? null, now: now.get(place) ?? null }]));
}
/** Changes that are no longer as they were made, because something else came after them. */
export function overtaken(d: SceneDocument, changes: readonly Change[]): Change[] { const now = places(d); return changes.filter((c) => !same(now.get(c.place), c.now)); }

/**
 * Edits that give the places their old values again. `null` stands for a field that was not there, because JSON has no word
 * for it. The order matters: nodes come back before anything uses them, and go after nothing does.
 */
export function backEdits(changes: readonly Change[]): SceneEdit[] {
  const back: SceneEdit[] = [], settings: SceneEdit[] = [], uses: SceneEdit[] = [], gone: SceneEdit[] = [];
  const made = new Set(changes.flatMap((c) => (!c.place.startsWith('~') && !c.place.includes('.') && c.was === null ? [c.place] : [])));
  for (const { place, was, now } of changes) {
    if (place === '~shots') uses.push({ op: 'set-shots', value: was as Shot[] });
    else if (place === '~output') uses.push({ op: 'set-output', value: was as NodeRef[] });
    else if (place.startsWith('~grade.')) settings.push({ op: 'set-grade', value: { [place.slice(7)]: was } as Partial<Grade> });
    else if (place.startsWith('~scene.')) settings.push({ op: 'set-scene', value: { [place.slice(7)]: was } } as unknown as SceneEdit);
    else if (!place.includes('.')) {
      if (was === null) gone.push({ op: 'remove-node', node: place });
      else if (now === null) back.push({ op: 'add-node', value: { id: place, ...(was as Rest) } });
      else uses.push({ op: 'update-node', node: place, value: Object.fromEntries(FIELDS.flatMap((k) => (same((was as Rest)[k], (now as Rest)[k]) ? [] : [[k, (was as Rest)[k] ?? null]]))) as Partial<Rest> });
    } else {
      const at = place.indexOf('.'), node = place.slice(0, at), param = place.slice(at + 1), before = (was ?? {}) as Setting, after = (now ?? {}) as Setting;
      // The node goes as a whole, and its settings with it.
      if (made.has(node)) continue;
      if (!same(before.value, after.value)) settings.push(before.value === undefined ? { op: 'reset-param', node, param } : { op: 'set-param', node, param, value: before.value });
      if (!same(before.track, after.track)) settings.push(before.track ? { op: 'set-track', value: before.track } : { op: 'remove-track', node, param });
    }
  }
  return [...back, ...settings, ...uses, ...gone];
}

// ---------------------------------------------------------------- words
const GRADE_NAMES: Record<string, string> = { exposure: 'Exposure', contrast: 'Contrast', saturation: 'Saturation', temperature: 'Warmth', bloom: 'Bloom', vignette: 'Vignette', grain: 'Grain', paint: 'Painted', brush: 'Brush size' };
const SCENE_NAMES: Record<string, string> = { name: 'File name', title: 'Title', description: 'Description', seed: 'Scene seed', duration: 'Length', fps: 'Frames per second', loop: 'Loop', shutter: 'Shutter', metresPerUnit: 'Scale', aspect: 'Format' };
const words = (name: string): string => name.replace(/([A-Z])/g, (c) => ` ${c.toLowerCase()}`).replace(/^./, (c) => c.toUpperCase());
/** Name of a place for a person. `labels` gives the names of nodes, also of those that are gone. */
export function placeName(place: string, labels: (node: string) => string | undefined): string {
  if (place === '~shots') return 'Shots';
  if (place === '~output') return 'What is in the picture';
  if (place.startsWith('~grade.')) return GRADE_NAMES[place.slice(7)] ?? place.slice(7);
  if (place.startsWith('~scene.')) return SCENE_NAMES[place.slice(7)] ?? place.slice(7);
  const at = place.indexOf('.');
  return at < 0 ? labels(place) ?? place : `${labels(place.slice(0, at)) ?? place.slice(0, at)}, ${words(place.slice(at + 1)).toLowerCase()}`;
}
const figure = (x: unknown): string => (typeof x === 'number' ? String(+x.toPrecision(4)) : typeof x === 'boolean' ? (x ? 'on' : 'off') : Array.isArray(x) ? x.map(figure).join(', ') : String(x));
/** What happened there, such as "2 to 3.5". `usual` knows the value of a setting that nobody set. */
/** How far a whole animation moved, or null when more than that changed. */
function shifted(was: ParamTrack['keys'], now: ParamTrack['keys']): string | null {
  if (was.length !== now.length || was.some((k, i) => k.t !== now[i].t || !same(k.ease, now[i].ease) || typeof k.value !== 'number' || typeof now[i].value !== 'number')) return null;
  const by = now.map((k, i) => (k.value as number) - (was[i].value as number)), [first] = by;
  return first !== 0 && by.every((x) => Math.abs(x - first) <= 1e-6 * Math.max(1, Math.abs(first))) ? `whole animation ${first > 0 ? '+' : ''}${figure(+first.toPrecision(5))}` : null;
}
export function changeText(c: Change, usual: (place: string) => unknown = () => undefined): string {
  if (c.place === '~shots') { const a = (c.was as Shot[]).length, b = (c.now as Shot[]).length; return a === b ? 'changed' : `${a} to ${b}`; }
  if (c.place === '~output') return 'changed';
  if (c.place.startsWith('~')) return `${c.was === null ? 'none' : figure(c.was)} to ${c.now === null ? 'none' : figure(c.now)}`;
  if (!c.place.includes('.')) {
    if (c.was === null) return 'added';
    if (c.now === null) return 'removed';
    const a = c.was as Rest, b = c.now as Rest;
    if ((a.enabled !== false) !== (b.enabled !== false)) return b.enabled === false ? 'hidden' : 'shown';
    return same(a.inputs, b.inputs) ? 'changed' : 'connected differently';
  }
  const a = (c.was ?? {}) as Setting, b = (c.now ?? {}) as Setting;
  if (b.track) return a.track ? shifted(a.track.keys, b.track.keys) ?? 'keys changed' : `animated with ${b.track.keys.length} ${b.track.keys.length === 1 ? 'key' : 'keys'}`;
  if (a.track) return 'no longer animated';
  const said = (x: Setting): string => { const v = x.value ?? usual(c.place); return v === undefined ? 'usual value' : figure(v); };
  return `${said(a)} to ${said(b)}`;
}

/** JSON has no undefined, so in these edits null stands for a field that was not there. */
export const plainEdits = (edits: readonly SceneEdit[]): SceneEdit[] => edits.map((e) => (e.op === 'update-node' || e.op === 'set-scene' ? ({ ...e, value: Object.fromEntries(Object.entries(e.value).map(([k, v]) => [k, v ?? undefined])) } as SceneEdit) : e));
