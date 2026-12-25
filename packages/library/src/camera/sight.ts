import { add, dot, normalize, scale, sub, type CameraPose, type InstanceSet, type NodeRef, type SceneDocument, type SceneValue, type Shape, type Vec3 } from '@genesis/sdk';
import { rigOf, SENSOR, type Rig } from './rig.ts';

/** An object that is outside the picture, or almost, during a part of a shot. */
export interface OutOfSight {
  /** The node that makes it. */
  readonly object: string;
  /** Set for a part, named "node › part", of an object that is seen otherwise. It may stand outside on purpose. */
  readonly part?: true;
  readonly from: number; readonly to: number;
  /** Share of it that is in the picture at the worst moment, from 0 to 1. */
  readonly inPicture: number;
  readonly side: string;
  /** From the edge of the picture to its nearest part, in frame widths and in scene units at its distance. Null behind the camera. */
  readonly widths: number | null; readonly units: number | null;
  /** Its middle at the worst moment, and the middle of the picture at the same distance. Something placed there is seen. */
  readonly at: Vec3; readonly middle: Vec3;
  /** Shots that show it. */
  readonly seenIn: readonly string[];
  readonly says: string;
}
/** What one shot shows of the scene. */
export interface Sight {
  /** Objects that are in the picture during the whole shot. */
  readonly shows: readonly string[];
  readonly outside: readonly OutOfSight[];
}
export interface Seen { readonly name: string; readonly scene: SceneValue }
export interface Look { readonly id: string; readonly start: number; readonly end: number; readonly pose: (t: number) => CameraPose }

/** Directions of the points that stand for the hull of a shape: corners, edges and faces of a cube, and a few between them. */
const WAYS: readonly Vec3[] = (() => {
  const out: Vec3[] = [];
  for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) if (x || y || z) out.push(normalize([x, y, z]));
  for (const a of [-1, 1]) for (const b of [-0.4, 0.4]) out.push(normalize([a, b, 0]), normalize([0, a, b]), normalize([b, 0, a]));
  return out;
})();
interface Hull { readonly points: readonly Vec3[]; readonly min: Vec3; readonly max: Vec3 }
const hulls = new WeakMap<object, Hull>();
function hullOf(s: Shape): Hull {
  const known = hulls.get(s);
  if (known) return known;
  let points: Vec3[];
  if (s.kind === 'sphere') points = [...WAYS];
  else if (s.kind === 'mesh') {
    const best = WAYS.map(() => -Infinity), at = WAYS.map(() => 0), q = s.positions;
    for (let i = 0; i < q.length; i += 3) for (let k = 0; k < WAYS.length; k++) { const w = WAYS[k], d = q[i] * w[0] + q[i + 1] * w[1] + q[i + 2] * w[2]; if (d > best[k]) { best[k] = d; at[k] = i; } }
    points = q.length ? [...new Set(at)].map((i): Vec3 => [q[i], q[i + 1], q[i + 2]]) : [];
  } else points = [0, 1, 2, 3, 4, 5, 6, 7].map((i): Vec3 => [i & 1 ? s.max[0] : s.min[0], i & 2 ? s.max[1] : s.min[1], i & 4 ? s.max[2] : s.min[2]]);
  const side = (f: (...x: number[]) => number): Vec3 => [f(...points.map((c) => c[0])), f(...points.map((c) => c[1])), f(...points.map((c) => c[2]))];
  const h = { points, min: side(Math.min), max: side(Math.max) };
  hulls.set(s, h);
  return h;
}

type Point = readonly [number, number];
const areaOf = (q: readonly Point[]): number => { let a = 0; for (let i = 0; i < q.length; i++) { const p = q[i], n = q[(i + 1) % q.length]; a += p[0] * n[1] - n[0] * p[1]; } return Math.abs(a) / 2; };
/** Outline round a cloud of points. */
function outline(points: Point[]): Point[] {
  const s = points.sort((a, b) => a[0] - b[0] || a[1] - b[1]), half = (all: readonly Point[]): Point[] => {
    const out: Point[] = [];
    for (const c of all) { while (out.length > 1 && (out.at(-1)![0] - out.at(-2)![0]) * (c[1] - out.at(-2)![1]) <= (out.at(-1)![1] - out.at(-2)![1]) * (c[0] - out.at(-2)![0])) out.pop(); out.push(c); }
    return out.slice(0, -1);
  };
  return [...half(s), ...half([...s].reverse())];
}
/** The part of an outline inside |x| ≤ w, |y| ≤ h. */
function cut(shape: readonly Point[], w: number, h: number): Point[] {
  let q = [...shape];
  for (const [k, sign, m] of [[0, 1, w], [0, -1, w], [1, 1, h], [1, -1, h]] as const) {
    const out: Point[] = [], over = (p: Point): number => p[k] * sign - m;
    q.forEach((a, i) => { const b = q[(i + 1) % q.length], u = over(a), v = over(b); if (u <= 0) out.push(a); if (u <= 0 !== v <= 0) { const x = u / (u - v); out.push([a[0] + (b[0] - a[0]) * x, a[1] + (b[1] - a[1]) * x]); } });
    q = out;
  }
  return q;
}

/** What the picture shows of one object at one moment. Lengths are in frame widths. */
interface Moment { readonly state: 'in' | 'edge' | 'out'; readonly share: number; readonly side: string; readonly gap: number | null; readonly depth: number; readonly at: Vec3; readonly rig: Rig }
/** Less than this share of an object in the picture counts as almost outside, unless that share still fills FILLS of the picture. */
const SHARE = 0.25, FILLS = 0.08;
/** Sets with more parts than this are judged by a regular choice of them, as long as that finds one in the picture. */
const MANY = 240;

interface Part { readonly set: InstanceSet; readonly places: (t: number) => Float32Array; /** Whether any moment showed it. */ seen: boolean }
function moment(sets: readonly Part[], pose: CameraPose, t: number, aspect: number): Moment | null {
  const rig = rigOf(pose), k = rig.focalLength / SENSOR, w = 0.5, h = 0.5 / aspect;
  let all = 0, inside = 0, fills = 0, near: { gap: number; dx: number; dy: number; depth: number } | null = null, behind = Infinity, touched = false;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], reach = [0, 0, 0, 0];
  const judge = (m: Float32Array, o: number, hull: Hull): boolean => {
    // The camera inside the box of a part means a room, a tunnel or a cloud round the viewer.
    const a = [m[o], m[o + 4], m[o + 8]] as Vec3, b = [m[o + 1], m[o + 5], m[o + 9]] as Vec3, c = [m[o + 2], m[o + 6], m[o + 10]] as Vec3, away = sub(rig.position, [m[o + 3], m[o + 7], m[o + 11]]);
    const bc: Vec3 = [b[1] * c[2] - b[2] * c[1], b[2] * c[0] - b[0] * c[2], b[0] * c[1] - b[1] * c[0]], det = dot(a, bc);
    if (Math.abs(det) < 1e-30) return false; // scaled to nothing
    const ca: Vec3 = [c[1] * a[2] - c[2] * a[1], c[2] * a[0] - c[0] * a[2], c[0] * a[1] - c[1] * a[0]], ab: Vec3 = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const local = [dot(away, bc) / det, dot(away, ca) / det, dot(away, ab) / det];
    if (local.every((x, i) => x > hull.min[i] && x < hull.max[i])) return true;
    const front: Vec3[] = [], back: Vec3[] = [];
    let far = 0, deep = -Infinity;
    for (const q of hull.points) {
      const p: Vec3 = [m[o] * q[0] + m[o + 1] * q[1] + m[o + 2] * q[2] + m[o + 3], m[o + 4] * q[0] + m[o + 5] * q[1] + m[o + 6] * q[2] + m[o + 7], m[o + 8] * q[0] + m[o + 9] * q[1] + m[o + 10] * q[2] + m[o + 11]];
      for (let i = 0; i < 3; i++) { if (p[i] < lo[i]) lo[i] = p[i]; if (p[i] > hi[i]) hi[i] = p[i]; }
      const v = sub(p, rig.position), e: Vec3 = [dot(v, rig.right), dot(v, rig.up), dot(v, rig.forward)];
      far = Math.max(far, Math.abs(e[0]), Math.abs(e[1]), Math.abs(e[2])); deep = Math.max(deep, e[2]);
      (e[2] > 0 ? front : back).push(e);
    }
    const edge = far * 1e-3, flat: Point[] = [];
    let depth = 0, aside = 0, n = 0;
    const put = (e: Vec3): void => { flat.push([(e[0] / e[2]) * k, (e[1] / e[2]) * k]); depth += e[2]; aside += Math.hypot(e[0], e[1]); n++; };
    for (const e of front) if (e[2] >= edge) put(e); else back.push(e);
    if (!flat.length) { behind = Math.min(behind, -deep); return false; }
    // What reaches behind the camera ends just in front of it. A line between any two points of a hull stays in the hull.
    const kept = front.filter((e) => e[2] >= edge);
    for (const e of back) for (const f of kept) { const x = (edge - e[2]) / (f[2] - e[2]); flat.push([((e[0] + (f[0] - e[0]) * x) / edge) * k, ((e[1] + (f[1] - e[1]) * x) / edge) * k]); }
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of flat) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const line = outline(flat), whole = areaOf(line), part = x0 >= -w && x1 <= w && y0 >= -h && y1 <= h ? whole : areaOf(cut(line, w, h));
    // Far from the middle the picture plane stretches things. The cube of this cosine takes that back, so equal parts count the same.
    const even = (depth / Math.hypot(depth, aside)) ** 3;
    all += whole * even; inside += part * even; fills += part;
    if (part > 0) touched = true;
    [x1 - w, -w - x0, y1 - h, -h - y0].forEach((v, i) => { reach[i] += Math.max(0, Math.min(v, 1)) * whole * even; });
    const dx = x0 > w ? x0 - w : x1 < -w ? x1 + w : 0, dy = y0 > h ? y0 - h : y1 < -h ? y1 + h : 0, gap = Math.hypot(dx, dy);
    if (!near || gap < near.gap) near = { gap, dx, dy, depth: depth / n };
    return false;
  };
  for (const one of sets) {
    const { set } = one, hull = hullOf(set.shape), m = one.places(t), before = [all, inside, fills, ...reach];
    if (!hull.points.length) continue;
    touched = false;
    for (let step = Math.max(1, Math.ceil(set.count / MANY)); ; step = 1) {
      for (let i = 0; i < set.count; i += step) if (judge(m, i * 12, hull)) { one.seen = true; return null; }
      if (touched || step === 1) break;
      [all, inside, fills, reach[0], reach[1], reach[2], reach[3]] = before;
    }
    if (touched) one.seen = true;
  }
  if (!Number.isFinite(lo[0])) return null; // nothing there at this moment
  const at = [0, 1, 2].map((i) => (lo[i] + hi[i]) / 2) as unknown as Vec3, found = near as { gap: number; dx: number; dy: number; depth: number } | null;
  if (!found) return { state: 'out', share: 0, side: 'behind the camera', gap: null, depth: behind, at, rig };
  const share = all > 0 ? inside / all : 0;
  if (inside > 0) {
    const most = reach.indexOf(Math.max(...reach));
    return { state: share < SHARE && fills < FILLS * 4 * w * h ? 'edge' : 'in', share, side: ['right', 'left', 'top', 'bottom'][most], gap: 0, depth: found.depth, at, rig };
  }
  const across = found.dx > 0 ? 'right' : found.dx < 0 ? 'left' : '', high = found.dy > 0 ? 'above' : found.dy < 0 ? 'below' : '';
  return { state: 'out', share: 0, side: [high, across].filter(Boolean).join(' ') || 'at the edge', gap: found.gap, depth: found.depth, at, rig };
}

const round = (x: number): number => +x.toPrecision(3), second = (t: number): number => +t.toFixed(2);
/** Reads as one place: "to the right of", "above and to the left of". */
const place = (side: string): string => side.split(' ').map((s) => (s === 'right' || s === 'left' ? `to the ${s}` : s)).join(' and ') + (/right|left/.test(side) ? ' of' : '');
const list = (names: readonly string[]): string => names.map((n) => `"${n}"`).join(', ');

/**
 * Says which objects a shot does not show, or hardly, when, and where they are instead. An object counts as in the picture when the
 * outline round it reaches in, so it may still be hidden behind something. A thing that surrounds the camera, such as a room,
 * is left out. `watch` names the shots that the answer is about. The others only tell where else an object can be seen.
 */
export function inspectSight(objects: readonly Seen[], looks: readonly Look[], fps: number, aspect: number, watch: readonly string[] = looks.map((l) => l.id), parts = true): Record<string, Sight> {
  const found = objects.map(({ name, scene }) => {
    const sets = scene.instances.filter((s) => s.count > 0).map((set): Part => {
      const m = new Float32Array(set.count * 12);
      let have = NaN;
      return { set, places: (t: number): Float32Array => { if (have !== t && (set.dynamic || Number.isNaN(have))) { set.sample(t, m, 0); have = t; } return m; }, seen: false };
    });
    const often = sets.reduce((n, s) => n + s.set.count, 0) > 2000 ? 1.5 : 4; // looks per second
    return { name, sets, shots: sets.length === 0 ? [] : looks.map((l) => {
      const last = Math.max(l.start, l.end - 1 / fps), frames = Math.round((last - l.start) * fps), steps = Math.min(frames, Math.max(1, Math.min(48, Math.ceil((last - l.start) * often))));
      const time = (f: number): number => (f >= frames ? last : l.start + f / fps), seen = new Map<number, Moment | null>();
      const look = (f: number): Moment | null => { if (!seen.has(f)) seen.set(f, moment(sets, l.pose(time(f)), time(f), aspect)); return seen.get(f)!; };
      const state = (f: number): string => look(f)?.state ?? 'in';
      const marks = steps === 0 ? [0] : [...new Set(Array.from({ length: steps + 1 }, (_, i) => Math.round((i / steps) * frames)))];
      // Between two moments that differ, the change is found to the frame.
      const spans: { from: number; to: number; state: string }[] = [{ from: marks[0], to: marks[0], state: state(marks[0]) }];
      for (let i = 1; i < marks.length; i++) {
        const now = state(marks[i]), run = spans.at(-1)!;
        if (now === run.state) { run.to = marks[i]; continue; }
        let a = marks[i - 1], b = marks[i];
        while (b - a > 1) { const mid = (a + b) >> 1; if (state(mid) === run.state) a = mid; else b = mid; }
        run.to = a; spans.push({ from: b, to: marks[i], state: now });
      }
      return { look: l, whole: frames, time, spans, at: (from: number, to: number): Moment => [...seen].filter(([f, m]) => m && f >= from && f <= to).map(([, m]) => m!).reduce((p, m) => (m.share < p.share || (m.share === p.share && (m.gap ?? 1e9) > (p.gap ?? 1e9)) ? m : p)) };
    }) };
  });
  // A part that no shot shows is told on its own, when the rest of its object is seen.
  const lost = parts ? found.flatMap(({ name, sets, shots }) => (sets.length > 1 && shots.some((x) => x.spans.some((v) => v.state === 'in')) ? sets.filter((x) => !x.seen).slice(0, 8).map((x): Seen => ({ name: `${name} › ${x.set.name}`, scene: { kind: 'scene', instances: [x.set], lights: [] } })) : [])) : [];
  const more = lost.length ? inspectSight(lost, looks, fps, aspect, watch, false) : {};
  // It is told once, in the shot that comes closest to it.
  const closest = (part: string): string | undefined => watch.map((id) => ({ id, far: Math.min(...more[id].outside.filter((o) => o.object === part).map((o) => o.widths ?? 1e6)) })).sort((a, b) => a.far - b.far)[0]?.id;
  return Object.fromEntries(watch.map((id) => [id, { shows: found.filter((o) => o.shots.some((x) => x.look.id === id && x.spans.every((v) => v.state === 'in'))).map((o) => o.name), outside: [...found.flatMap(({ name, shots }) => {
    const s = shots.find((x) => x.look.id === id);
    if (!s) return [];
    const seenIn = shots.filter((x) => x.spans.some((v) => v.state === 'in')).map((x) => x.look.id), always = s.spans.length === 1;
    return s.spans.filter((v) => v.state !== 'in').map((v): OutOfSight => {
      const m = s.at(v.from, v.to), r = m.rig, from = second(s.time(v.from)), to = second(s.time(v.to)), others = seenIn.filter((x) => x !== id);
      const middle = add(r.position, scale(r.forward, m.gap === null ? r.focus : m.depth)), units = m.gap === null ? null : round((m.gap * m.depth * SENSOR) / r.focalLength);
      const when = always ? 'during the whole shot' : v.from === v.to ? `at ${from} s` : `from ${from} to ${to} s`;
      const where = m.gap === null ? 'It is behind the camera' : `It is ${round(m.gap)} frame widths ${place(m.side)} the picture, which is ${units} units at its distance`;
      const says = v.state === 'edge' ? `${m.share < 0.01 ? 'less than 1' : `only ${Math.round(m.share * 100)}`} % of "${name}" is in the picture ${when}. The rest is beyond the ${m.side} edge`
        : `"${name}" is outside the picture ${when}. ${where}${others.length ? `. Shown by: ${list(others)}` : always && seenIn.length === 0 ? '. No shot shows it' : ''}`;
      return { object: name, from, to, inPicture: round(m.share), side: m.side, widths: m.gap === null ? null : round(m.gap), units, at: m.at.map(round) as unknown as Vec3, middle: middle.map(round) as unknown as Vec3, seenIn, says };
    });
  }), ...(more[id]?.outside ?? []).filter((o) => closest(o.object) === id).map((o): OutOfSight => ({ ...o, part: true }))] }]));
}

/** What a scene puts into the picture, one entry for each node that a person or an agent places. Lighting rigs bring lamps, floors and skies, which belong outside. */
export function objectsOf(doc: SceneDocument, outputOf: (r: NodeRef) => unknown, about: (generator: string) => { readonly category: string; readonly inputs: Readonly<Record<string, { readonly type: string; readonly many?: boolean }>> }): Seen[] {
  return doc.output.flatMap((out) => {
    let id = out.node;
    // Nodes that only change the scene of another one keep the name of that one.
    for (const past = new Set<string>(); !past.has(id);) {
      past.add(id);
      const n = doc.nodes.find((x) => x.id === id)!, g = about(n.generator), key = Object.keys(g.inputs).find((k) => g.inputs[k].type === 'scene' && !g.inputs[k].many && n.inputs?.[k]);
      if (n.enabled === false && !key) return [];
      if (g.category === 'lighting') return [];
      if (key) id = (n.inputs![key] as NodeRef).node;
    }
    return [{ name: id, scene: outputOf(out) as SceneValue }];
  });
}
