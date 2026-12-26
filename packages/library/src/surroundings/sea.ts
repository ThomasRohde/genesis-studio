import { createRandom, defineGenerator, mergeScenes, p, transformScene, xform, type Affine, type Material, type SurfaceProgram, type TracedShape, type Vec3 } from '@genesis/sdk';
import { fixed } from '../instances.ts';
import { noiseWgsl } from '../world/day.ts';

/** Waves of the sea. Each is `STEP` times as long as the one before, and `FALL` is how fast they get lower. Great waves get up to `WAVES` of them, so that water near the camera has small ripples too. */
const WAVES = 32, USUAL = 22, STEP = 0.8, FALL = 1.12, BIG = 6, FINE = 8, DRAG = 0.32, GRAVITY = 981, TAU = 2 * Math.PI;
/** Crests are never straight for long: how far they bend, in wave lengths, and how often. */
const BEND = [0.2, 0.31, 0.23] as const;
const sum = (n: number, of: (i: number) => number): number => { let s = 0; for (let i = 0; i < n; i++) s += of(i); return s; };
/** Mean of exp(s · (sin φ − 1)) over one wave. The WGSL below holds the same series. */
const mean = (s: number): number => { const q = (s * s) / 4; return Math.exp(-s) * (1 + q * (1 + (q / 4) * (1 + (q / 9) * (1 + (q / 16) * (1 + (q / 25) * (1 + q / 36)))))); };
const lower = (i: number, ripples: number): number => STEP ** (i * FALL) * (i < FINE ? 1 : 2 * ripples);
/** Up to this length a sea is young, and short waves are as steep as long ones. On great waves they are flatter, or the water would look like crumpled foil. */
const YOUNG = 1300, GREAT = 6 * YOUNG, TAME = 0.42;
const great = (length: number): number => Math.min(1, Math.max(0, Math.log(length / YOUNG) / Math.log(GREAT / YOUNG)));
const smooth = (a: number, b: number, x: number): number => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
/** How much a wave is flattened: the middle ones by `TAME`, and the small ones more, or near water would look like stone. */
const flat = (i: number): number => smooth(1, 5, i) + 0.32 * smooth(8, 17, i);
const tame = (i: number, length: number): number => 1 - (1 - TAME) * great(length) * flat(i);
const countOf = (length: number): number => Math.min(WAVES, USUAL + Math.round(Math.max(0, Math.log(length / YOUNG)) / Math.log(1 / STEP)));
/** How far steep crests lean forward. Low waves do not lean at all. */
const LEAN = 0.75, STEEP = [0.05, 0.1] as const;
const leanOf = (q: SeaOptions): number => Math.round(100 * LEAN * Math.min(1, q.chop * 1.4) * smooth(STEEP[0], STEEP[1], q.waveHeight / q.waveLength)) / 100;
const f = (x: number): string => { const s = String(+x.toPrecision(8)); return /[.e]/.test(s) ? s : `${s}.0`; };

export interface SeaOptions {
  /** From trough to crest, as a sailor would call it, and from crest to crest of the longest waves. */
  readonly waveHeight: number; readonly waveLength: number;
  /** 0 is round, 1 is steep with sharp crests. */
  readonly chop: number; readonly ripples: number;
  /** Where the waves go, in radians from +X towards −Z. */
  readonly direction: number; readonly speed: number; readonly duration: number; readonly level: number; readonly seed: number;
}
/** The surface of a sea as a plain function. It repeats after `duration`. */
export interface Sea {
  /** Height of the water over (x, z) at the time t in seconds. `from` leaves out waves that are shorter, which a large thing does not feel. */
  readonly height: (x: number, z: number, t: number, from?: number) => number;
  readonly level: number; readonly options: SeaOptions;
}
/** Direction against the wind and phase of each wave. Long waves follow the wind, short ones run everywhere. */
const courses = (seed: number): readonly (readonly [x: number, y: number, phase: number])[] => {
  const r = createRandom(seed).stream('waves');
  return Array.from({ length: WAVES }, (_, i) => { const a = i === 0 ? r.range(-0.08, 0.08) : r.range(-1, 1) * (0.42 + (1.1 * i) / USUAL); return [Math.cos(a), Math.sin(a), r.range(0, TAU)] as const; });
};
const sharp = (chop: number): number => 0.6 + 2 * chop;
/** Height of the first wave, so that all of them together are as high as asked: four times the standard deviation, as at sea. */
const swing = (q: SeaOptions): number => { const s = sharp(q.chop); return q.waveHeight / (4 * Math.sqrt((mean(2 * s) - mean(s) ** 2) * sum(USUAL, (i) => (lower(i, q.ripples) * tame(i, q.waveLength)) ** 2))); };

export function createSea(q: SeaOptions): Sea {
  const s = sharp(q.chop), m = mean(s), A = swing(q), lean = leanOf(q), c = Math.cos(q.direction), n = Math.sin(q.direction), k0 = TAU / q.waveLength;
  const waves = courses(q.seed).slice(0, countOf(q.waveLength)).map(([x, y, phase], i) => {
    const k = k0 / STEP ** i, turns = q.speed > 0 ? Math.max(1, Math.round((Math.sqrt(GRAVITY * k) * q.speed * q.duration) / TAU)) : 0;
    return { x, y, phase, k, w: (turns * TAU) / q.duration, a: lower(i, q.ripples) * tame(i, q.waveLength), lean: i < BIG ? lean : 0, length: TAU / k };
  });
  return {
    options: q, level: q.level,
    height: (x, z, t, from = 0) => {
      let u = x * c - z * n, v = x * n + z * c, h = 0;
      const w = u + BEND[0] * q.waveLength * Math.sin(k0 * BEND[1] * v + 1.3); v += BEND[0] * q.waveLength * Math.sin(k0 * BEND[2] * u + 0.4); u = w;
      for (const o of waves) {
        if (o.length < from) break;
        const g = o.k * (u * o.x + v * o.y) - o.w * t + o.phase, bent = g - o.lean * Math.sin(g), e = Math.exp(s * (Math.sin(bent) - 1)), pull = (DRAG / o.k) * Math.cos(bent) * (1 - o.lean * Math.cos(g)) * e;
        h += o.a * (e - m); u -= o.x * pull; v -= o.y * pull;
      }
      return q.level + A * h;
    },
  };
}

/** a = [height of the first wave, length of it, sharpness, ripples + 2 · hundredths of the lean], b = [direction, foam, speed, how far the sea goes]. */
export const seaWgsl = (id: string, seed: number, duration: number): string => {
  const list = courses(seed).map((v, i) => [...v, flat(i)]), rest = Array.from({ length: WAVES + 1 }, (_, n) => sum(WAVES - n, (j) => (lower(n + j, 0.5) / STEP ** (n + j)) ** 2)), all = sum(WAVES, (i) => lower(i, 1));
  return /* wgsl */ `${noiseWgsl(id)}
const ${id}_course = array<vec4f, ${WAVES}>(${list.map((v) => `vec4f(${v.map(f).join(', ')})`).join(', ')});
const ${id}_rest = array<f32, ${WAVES + 1}>(${rest.map(f).join(', ')});
fn ${id}_mean(s: f32) -> f32 { let q = s * s / 4.0; return exp(-s) * (1.0 + q * (1.0 + q / 4.0 * (1.0 + q / 9.0 * (1.0 + q / 16.0 * (1.0 + q / 25.0 * (1.0 + q / 36.0)))))); }
fn ${id}_wind(p: vec2f, b: vec4f) -> vec2f { let c = cos(b.x); let n = sin(b.x); return vec2f(p.x * c - p.y * n, p.x * n + p.y * c); }
/** x = how great the waves are, from 0 for a young sea to 1, y = how far crests lean, z = ripples, w = number of waves. */
fn ${id}_kind(a: vec4f) -> vec4f { let far = max(log(a.y / ${f(YOUNG)}), 0.0); let lean = floor(a.w * 0.5); return vec4f(min(far / ${f(Math.log(GREAT / YOUNG))}, 1.0), 0.01 * lean, a.w - 2.0 * lean, min(${f(USUAL)} + round(far / ${f(Math.log(1 / STEP))}), ${f(WAVES)})); }
/** x = height, yz = place on the water, which small things keep to while waves pass, w = how much of a crest this is. */
fn ${id}_waves(at: vec2f, t: f32, n: f32, a: vec4f, b: vec4f) -> vec4f {
  var q = at + ${f(BEND[0])} * a.y * sin(${f(TAU)} / a.y * vec2f(${f(BEND[1])}, ${f(BEND[2])}) * at.yx + vec2f(1.3, 0.4)); let m = ${id}_mean(a.z); var h = 0.0; var k = ${f(TAU)} / a.y; var low = 1.0; var crest = 0.0; let kind = ${id}_kind(a);
  let last = min(i32(ceil(n)), ${WAVES}); let beat = sqrt(${f(GRAVITY)}) * b.z * ${f(duration / TAU)};
  for (var i = 0; i < last; i++) {
    let c = ${id}_course[i]; let turns = select(0.0, max(1.0, round(sqrt(k) * beat)), b.z > 0.0);
    let g = k * dot(q, c.xy) - turns * ${f(TAU / duration)} * t + c.z; let lean = select(0.0, kind.y, i < ${BIG}); let bent = g - lean * sin(g); let e = exp(a.z * (sin(bent) - 1.0)); let w = min(n - f32(i), 1.0);
    h += low * select(2.0 * kind.z, 1.0, i < ${FINE}) * (1.0 - ${f(1 - TAME)} * kind.x * c.w) * w * (e - m); if (i < ${BIG}) { crest += low * e; }
    q -= c.xy * (${f(DRAG)} / k * cos(bent) * (1.0 - lean * cos(g)) * e * w); k *= ${f(1 / STEP)}; low *= ${f(STEP ** FALL)};
  }
  return vec4f(a.x * h, q, crest * ${f(1 / sum(BIG, (i) => STEP ** (i * FALL)))});
}
fn ${id}(o: vec3f, d: vec3f, tmax: f32, time: f32, any_hit: bool, a: vec4f, b: vec4f) -> TracedHit {
  let hi = a.x * ${f(all * 0.52)}; let lo = -a.x * ${f(all * 0.4)}; var t0 = 0.0; var t1 = tmax; let miss = TracedHit(INF, 0u);
  if (o.y > hi) { if (d.y >= 0.0) { return miss; } t0 = (hi - o.y) / d.y; }
  if (d.y > 0.0) { t1 = min(t1, (hi - o.y) / d.y); } else if (d.y < 0.0) { t1 = min(t1, (lo - o.y) / d.y); }
  // The sea is round.
  let qa = max(dot(d.xz, d.xz), 1e-12); let qb = dot(o.xz, d.xz); let disc = qb * qb - qa * (dot(o.xz, o.xz) - b.w * b.w); if (disc <= 0.0) { return miss; }
  t0 = max(t0, (-qb - sqrt(disc)) / qa); t1 = min(t1, (-qb + sqrt(disc)) / qa); if (t0 >= t1) { return miss; }
  let kind = ${id}_kind(a); let steep = a.x / a.y * ${f(TAU * 2)} * (1.0 + kind.y) + 0.06; let fall = 1.0 / (abs(d.y) + steep * sqrt(qa)); let least = a.y * 0.006;
  // One loop finds the surface and then closes in on it, because each further call of the waves costs seconds when a shader is built.
  var t = t0; var was = t0; var before = 0.0; var side = 1.0; var lift = 0.0; var n = 0.0; let steps = select(72, 20, any_hit);
  var close = 0; var x0 = 0.0; var x1 = 0.0; var g0 = 0.0; var g1 = 0.0;
  for (var i = 0; i < steps + 4; i++) {
    let p = o + d * t; if (close == 0) { if (i >= steps) { break; } n = clamp(log(a.y / max(t * 0.0045, a.y * 1e-3)) * ${f(1 / Math.log(1 / STEP))}, 3.0, select(kind.w, 7.0, any_hit)); }
    var gap = p.y - ${id}_waves(${id}_wind(p.xz, b), time, select(n, min(n, 12.0), close == 0), a, b).x;
    // A ray that starts on the water itself is above it, even where these few waves say otherwise.
    if (i == 0) { if (gap < -0.5 * a.x - 0.0006 * t) { side = -1.0; } else if (gap < 1e-3 * a.x) { lift = 1e-3 * a.x - gap; } }
    gap = (gap + lift) * side;
    if (close > 0) {
      if (gap > 0.0) { x0 = t; g0 = gap; } else { x1 = t; g1 = gap; }
      close++; if (close > 4) { return TracedHit(t, u32(n * 64.0)); }
      t = mix(x0, x1, clamp(g0 / (g0 - g1), 0.05, 0.95)); continue;
    }
    if (i > 0 && gap <= 0.0) {
      if (any_hit) { return TracedHit(t, 0u); }
      x0 = was; x1 = t; g0 = before; g1 = gap; close = 1; t = mix(x0, x1, clamp(g0 / max(g0 - g1, 1e-9), 0.05, 0.95)); continue;
    }
    if (t >= t1) { return miss; }
    was = t; before = max(gap, 1e-4 * a.x); t = min(t + max(gap * fall, least + 0.008 * t), t1);
  }
  if (any_hit || d.y >= 0.0 || side < 0.0) { return miss; }
  let level = -o.y / d.y; if (level > 0.0 && level < tmax) { return TracedHit(level, u32(n * 64.0)); } return miss;
}
fn ${id}_at(prim: u32, p: vec3f, time: f32, a: vec4f, b: vec4f) -> TracedPoint {
  let n = f32(prim) / 64.0; let kind = ${id}_kind(a); let wild = min(kind.y * 1.6, 1.0); let q = ${id}_wind(p.xz, b); let size = a.y * pow(${f(STEP)}, n); let e = 0.12 * size;
  // The place itself, two beside it for the slope, and the same place a little and longer ago for the foam.
  let beat = 0.11 * sqrt(a.y * ${f(TAU / GRAVITY)}) / max(b.z, 0.05) * (1.0 + 0.4 * wild); let edge = mix(0.98, 0.24, b.y); var here = vec4f(0.0); var dx = 0.0; var dy = 0.0; var fresh = 0.0;
  for (var k = 0; k < select(3, 6, b.y > 0.0); k++) {
    let w = ${id}_waves(q + vec2f(select(0.0, e, k == 1), select(0.0, e, k == 2)), time - f32(max(k - 2, 0)) * beat, select(n, ${f(BIG)}, k > 2), a, b);
    if (k == 0) { here = w; } else if (k == 1) { dx = w.x - here.x; } else if (k == 2) { dy = w.x - here.x; }
    if (k == 0 || k > 2) { fresh = max(fresh, select(1.0, 0.8 - 0.2 * f32(k - 2), k > 2) * smoothstep(edge, edge + 0.3, w.w)); }
  }
  let g = vec2f(dx, dy) / e; let c = cos(b.x); let s = sin(b.x); let i = i32(n);
  // Waves that are too small for this pixel make it rough instead.
  let lost = max(mix(${id}_rest[i], ${id}_rest[min(i + 1, ${WAVES})], fract(n)) - ${id}_rest[i32(kind.w)], 0.0) * pow(a.x * ${f(TAU)} / a.y * (1.0 - ${f(1 - TAME)} * kind.x * ${id}_course[min(i, ${WAVES - 1})].w), 2.0) * select(4.0 * kind.z * kind.z, 1.0, i < ${FINE});
  // Crests break, and what they leave behind fades while the wave runs on.
  var foam = 0.0; if (b.y > 0.0) {
    // Foam is not much coarser on great waves.
    let scale = mix(min(a.y, sqrt(a.y * 1300.0)), 1300.0 * sqrt(sqrt(a.y / 1300.0)), wild); let u = here.yz / scale; var net = 0.0; var w = 0.5 - 0.1 * wild; var r = vec3f(u.x * 14.0 * (1.0 - 0.55 * wild), 0.0, u.y * 25.0); let cell = size / scale;
    for (var k = 0; k < select(6, 8, wild > 0.0); k++) { let keep = smoothstep(0.9, 0.3, cell * 20.0 * pow(2.03, f32(k))); net += w * mix(0.5, 1.0 - 2.2 * abs(${id}_noise(r)), keep); r = ${id}_turn(r) * 2.03 + 11.7; w *= 0.62 + 0.11 * wild; }
    if (wild > 0.0) { let place = ${id}_noise(vec3f(u.x * 1.3, 71.0, u.y * 1.9)) + 0.5 * ${id}_noise(vec3f(u.x * 3.9, 77.0, u.y * 5.0)); fresh = clamp(fresh * mix(1.0, 0.6 + 0.9 * smoothstep(-0.3, 0.35, place), wild), 0.0, 1.0); }
    // Fresh foam is nearly closed, old foam is a net with holes, and a storm draws thin streaks along the wind.
    foam = smoothstep(0.98 - (0.66 + 0.02 * wild) * fresh, 1.16 - (0.5 + 0.1 * wild) * fresh, net * 0.95) * smoothstep(0.0, 0.12, fresh) * clamp(0.55 + 0.6 * net, 0.0, 1.0);
    let streak = 1.0 - 2.6 * abs(${id}_noise(vec3f(u.x * 7.0, 4.0, u.y * 58.0 + 3.0 * ${id}_noise(vec3f(u.x * 5.0, 9.0, u.y * 6.0)))));
    foam = max(foam, 0.5 * b.y * b.y * smoothstep(0.55, 1.0, streak) * smoothstep(0.35, 0.75, net) * smoothstep(0.06, 0.02, cell));
    // The breaking edge itself is closed and torn at its rim.
    foam = max(foam, wild * b.y * 1.15 * smoothstep(0.66, 0.92, fresh + 0.55 * (net - 0.55)) * (0.72 + 0.4 * net));
    // On great steep waves the wind draws old foam into long broken lines, and they run down the faces.
    if (wild > 0.0) {
      let line = 1.0 - 2.4 * abs(${id}_noise(vec3f(u.x * 2.6, 21.0, u.y * 46.0 + 4.0 * ${id}_noise(vec3f(u.x * 3.0, 33.0, u.y * 5.0))))); let patch_ = ${id}_noise(vec3f(u.x * 1.7, 45.0, u.y * 4.0));
      foam = max(min(foam, 1.0), wild * b.y * 0.7 * smoothstep(0.42, 1.15, line + 0.7 * patch_) * smoothstep(0.38, 0.78, net) * smoothstep(0.12, 0.03, cell));
    }
  }
  return TracedPoint(normalize(vec3f(-(g.x * c + g.y * s), 1.0, g.x * s - g.y * c)), vec4f(foam, here.w, lost, wild * smoothstep(0.0, 0.8, fresh)));
}
fn ${id}_moved(prim: u32, p: vec3f, time: f32, dt: f32, a: vec4f, b: vec4f) -> vec3f {
  let q = ${id}_wind(p.xz, b); let n = min(f32(prim) / 64.0, ${f(BIG)}); var way = 0.0; for (var k = 0; k < 2; k++) { way = ${id}_waves(q, time - f32(1 - k) * dt, n, a, b).x - way; } return vec3f(0.0, way, 0.0);
}`;
};
/** a = [how far the sea goes, light in the crests, 0, 0]. */
export const SEA_LOOK: SurfaceProgram = {
  id: 'open_sea_look',
  wgsl: /* wgsl */ `
fn open_sea_look(s: ptr<function, Surface>, a: vec4f, b: vec4f) {
  let foam = (*s).data.x; let crest = (*s).data.y;
  // Light shines through thin crests.
  // Breaking waves leave water full of air, which is pale and dull.
  let air = (*s).data.w; let deep = mix((*s).base, vec3f(0.05, 0.12, 0.12), 0.4 * air); let thin = deep * 2.2 + vec3f(0.004, 0.03, 0.026);
  (*s).base = mix(mix(deep * 0.55, thin, a.y * smoothstep(0.25, 0.95, crest)), vec3f(0.68, 0.84, 0.96), foam);
  (*s).roughness = mix(clamp(sqrt(sqrt(0.0016 + 0.32 * (*s).data.z)), 0.05, 0.6), 0.75, foam);
  let far = smoothstep(0.3, 0.97, length((*s).p.xz) / a.x); (*s).sky = pow(far, 1.5);
}`,
};

declare module '@genesis/sdk' { interface ValueTypes { sea: Sea } }

export const sea = defineGenerator({
  id: 'surroundings.sea', version: '1.0.0', category: 'surroundings',
  title: 'Sea',
  summary: 'Open water to the horizon, from a calm evening to a storm: long swell with sharp crests and small ripples, foam on breaking waves, and light that shines through them.',
  notes: 'Put `surroundings.sky` beside it: water looks like the sky that it mirrors, and it is grey without one. A low sun behind the subject gives a path of light. One unit is taken as one centimetre, so the usual waves are 60 cm high. For another scale change `waveHeight`, `waveLength` and `reach` together. Things that float: connect the output `sea` to `surroundings.afloat`. Your own generators can take the input type `sea` and call `sea.height(x, z, t)`. The water is not transparent. For a view from below use `surroundings.underwater`.',
  tags: ['sea', 'ocean', 'water', 'waves', 'swell', 'storm', 'lake', 'foam', 'surf', 'boat', 'ship', 'horizon', 'coast'], temporal: 'closed-form', cost: { cookMs: 2, instances: 1 },
  params: {
    waveHeight: p.float(60, { min: 0.01, max: 100000, scale: 'log', group: 'Waves', description: 'From trough to crest, in scene units. 10 is calm, 60 a breeze and 600 a storm.' }),
    waveLength: p.float(1300, { min: 1, max: 1000000, scale: 'log', group: 'Waves', description: 'From crest to crest of the longest waves. Fifteen to twenty-five times the height looks real, and a storm has steeper waves.' }),
    chop: p.float(0.5, { min: 0, max: 1, group: 'Waves', description: '0 is round swell, 1 has steep and sharp crests.' }),
    ripples: p.float(0.5, { min: 0, max: 1, group: 'Waves', description: 'Small waves on the large ones. They break up what the water mirrors.' }),
    direction: p.float(-60, { min: -360, max: 360, unit: '°', group: 'Waves', description: 'Where the waves go. 0 is to the right, 90 away from the usual camera and −90 towards it.' }),
    speed: p.float(1, { min: 0, max: 10, group: 'Waves', description: '1 is as fast as real waves of this length. Every wave fits a whole number of times into the scene, so the loop has no seam.' }),
    foam: p.float(0.5, { min: 0, max: 1, group: 'Look', description: 'White water on the crests. Low waves have little of it.' }),
    color: p.color([0.008, 0.05, 0.062], { group: 'Look', description: 'Colour of the depth. The surface takes most of its look from the sky.' }),
    translucency: p.float(0.6, { min: 0, max: 1, group: 'Look', description: 'Light that shines through the crests.' }),
    y: p.float(0, { min: -100000, max: 100000, group: 'Place', description: 'Mean height of the water.' }),
    reach: p.float(40000, { min: 10, max: 1000000, scale: 'log', group: 'Place', description: 'How far the sea goes before it melts into the sky, in scene units.' }),
  },
  examples: {
    calm: { waveHeight: 9, waveLength: 700, chop: 0.2, ripples: 0.6, foam: 0 }, swell: { waveHeight: 130, waveLength: 3600, chop: 0.25, ripples: 0.35, foam: 0.1 },
    storm: { waveHeight: 620, waveLength: 7000, chop: 0.8, ripples: 0.75, foam: 0.9, color: [0.012, 0.038, 0.042] }, 'tropical blue': { waveHeight: 35, waveLength: 900, color: [0.01, 0.16, 0.2], translucency: 1, foam: 0.25 },
  },
  inputs: {}, outputs: { scene: { type: 'scene' }, sea: { type: 'sea', description: 'The surface as a plain function: `height(x, z, t)`.' } },
  cook({ params: q, context }) {
    const options: SeaOptions = { waveHeight: q.waveHeight, waveLength: q.waveLength, chop: q.chop, ripples: q.ripples, direction: (q.direction * Math.PI) / 180, speed: q.speed, duration: Math.max(context.duration, 0.1), level: q.y, seed: context.random.seed };
    const id = `sea_${context.random.seed.toString(36)}`, A = swing(options), all = sum(WAVES, (i) => lower(i, 1)), white = Math.min(1, q.foam * Math.min(1.4, 0.25 + (11 * q.waveHeight) / q.waveLength));
    const shape: TracedShape = {
      kind: 'traced', min: [-q.reach, -A * all * 0.4, -q.reach], max: [q.reach, A * all * 0.52, q.reach], program: { id, wgsl: seaWgsl(id, options.seed, options.duration) }, storage: [], moves: true,
      a: [A, q.waveLength, sharp(q.chop), q.ripples + 2 * Math.round(100 * leanOf(options))], b: [options.direction, white < 0.13 ? 0 : white, q.speed, q.reach],
    };
    const water: Material = { name: 'sea', baseColor: q.color as Vec3, metallic: 0, roughness: 0.05, ior: 1.33, mirrors: true, finish: { program: SEA_LOOK, a: [q.reach, q.translucency, 0, 0] } };
    return { outputs: { scene: { kind: 'scene', lights: [], instances: [fixed('sea', shape, water, [xform().translate(0, q.y, 0)])] }, sea: createSea(options) } };
  },
});

/** Where a thing on the water is: carried by the waves under its whole length, tilted, and pushed along a little. */
export const afloat = defineGenerator({
  id: 'surroundings.afloat', version: '1.0.0', category: 'surroundings',
  title: 'Afloat',
  summary: 'Lets anything float on the sea: a boat, a buoy, a crate, a person. It rises, sinks and tilts with the waves under it.',
  notes: 'Connect the output `sea` of `surroundings.sea` and the scenes of all its parts to `things`, and put the scene of this node in the output instead of the thing. Build the thing as if the water were flat at the height of the sea, with its part under water below it. `length` and `width` say how much water carries it: a long ship goes through short waves, a buoy follows each of them. Lamps stay where they are.',
  tags: ['float', 'boat', 'ship', 'buoy', 'water', 'sea', 'swim', 'raft'], temporal: 'closed-form', cost: { cookMs: 1 },
  params: {
    x: p.float(0, { min: -1000000, max: 1000000, group: 'Thing', description: 'Its middle, in scene units. The thing stays there and turns about this point.' }), z: p.float(0, { min: -1000000, max: 1000000, group: 'Thing' }),
    length: p.float(400, { min: 0.1, max: 1000000, scale: 'log', group: 'Thing', description: 'Along `heading`, in scene units.' }), width: p.float(150, { min: 0.1, max: 1000000, scale: 'log', group: 'Thing' }),
    heading: p.float(0, { min: -360, max: 360, unit: '°', group: 'Thing', description: 'Where its length points. 0 is along x, 90 away from the usual camera.' }),
    tilt: p.float(0.85, { min: 0, max: 1.5, group: 'Motion', description: '0 stays upright, 1 lies on the water like a leaf.' }), rise: p.float(1, { min: 0, max: 1.5, group: 'Motion', description: 'How much of the height of the waves it follows.' }),
    drift: p.float(0.5, { min: 0, max: 1, group: 'Motion', description: 'The little way that passing waves push it to and fro.' }),
  },
  inputs: { things: { type: 'scene', many: true, description: 'The parts of the thing that floats.' }, sea: { type: 'sea' } }, outputs: { scene: { type: 'scene' }, motion: { type: 'motion' } },
  cook({ params: q, inputs: { things, sea: on } }) {
    const a = (q.heading * Math.PI) / 180, ux = Math.cos(a), uz = -Math.sin(a), vx = Math.sin(a), vz = Math.cos(a), spots = [-0.4, 0, 0.4], least = 0.8 * Math.min(q.length, q.width);
    const sample = (t: number, out: Affine): void => {
      let mean = 0, pitch = 0, roll = 0;
      for (const i of spots) for (const j of spots) {
        const h = on.height(q.x + i * q.length * ux + j * q.width * vx, q.z + i * q.length * uz + j * q.width * vz, t, least) - on.level; mean += h / 9; pitch += (h * i) / (0.96 * q.length); roll += (h * j) / (0.96 * q.width);
      }
      // Along x the bow goes up with a turn about z, and along z the side goes up with a turn about x the other way.
      const push = -0.5 * q.drift * mean, up = Math.atan(pitch) * q.tilt, lean = Math.atan(roll) * q.tilt;
      const wx = Math.cos(on.options.direction) * push * 0.6, wz = -Math.sin(on.options.direction) * push * 0.6;
      xform().translate(q.x + wx, on.level + mean * q.rise, q.z + wz).rotateY(a).rotateZ(up).rotateX(-lean).rotateY(-a).translate(-q.x, -on.level, -q.z).write(out);
    };
    const motion = { kind: 'motion' as const, dynamic: true, sample };
    return { outputs: { scene: transformScene(mergeScenes(...things), motion), motion } };
  },
});
