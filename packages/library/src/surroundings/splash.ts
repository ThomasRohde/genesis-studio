import { defineGenerator, p, xform, type InstanceSet, type Material, type SurfaceProgram, type TracedShape, type Vec3 } from '@genesis/sdk';
import { fixed } from '../instances.ts';
import { noiseWgsl } from '../world/day.ts';
import type { Sea } from './sea.ts';

const GRAVITY = 981, ID = 'splash';
/** Of the time to the top: how much younger the water already is when it leaves the rock, how long a burst lasts, and how far below its foot it still falls, in heights. */
const EARLY = 0.06, LAST = 2.2, UNDER = 0.35;
/** Greatest speeds, as shares of the speed that reaches the full height: across the wall, and upwards. */
const ACROSS = 0.42, UP = 1.12;

/**
 * Every drop flies on its own parabola: r = v (t + e) − g t² / 2. So at one moment the place of a drop tells the speed v that it left
 * with, and the whole burst is a fixed cloud of speeds that is seen larger and larger. A straight ray stays straight in that cloud. The sheet
 * tears because its holes grow, and the drops keep their size while the space between them grows.
 *
 * +X is the way of the wave, Z runs along the wall that it hits.
 * a = [moment of the burst, length of the loop, speed that reaches the height, half width in speeds], b = [wind in shares of gravity, chance, mist, drops].
 */
export const SPLASH_WGSL = /* wgsl */ `${noiseWgsl(ID)}
struct splash_Now { age: f32, part: f32, size: f32, high: f32, shift: vec3f }
fn splash_now(time: f32, a: vec4f, b: vec4f) -> splash_Now {
  let turn = (time - a.x) / a.y; let age = (turn - floor(turn)) * a.y; let rise = a.z / ${GRAVITY}.0;
  return splash_Now(age, age / rise * ${1 / LAST}, a.z * (age + ${EARLY} * rise), a.z * rise * 0.5, vec3f(-0.5 * b.x, 0.5, 0.0) * ${GRAVITY}.0 * age * age);
}
fn splash_dice(o: vec3f, d: vec3f) -> u32 { let x = bitcast<vec3u>(o); let y = bitcast<vec3u>(d); var h = x.x ^ (x.y * 0x9e3779b9u) ^ (x.z * 0x85ebca6bu) ^ (y.x * 0xc2b2ae35u) ^ (y.y * 0x27d4eb2fu) ^ (y.z * 0x165667b1u); h = (h ^ (h >> 15u)) * 0x2c1b3c6du; h = (h ^ (h >> 12u)) * 0x297a2d39u; return h ^ (h >> 15u); }
fn splash_roll(s: ptr<function, u32>) -> f32 { *s = *s * 747796405u + 2891336453u; let w = ((*s >> ((*s >> 28u) + 4u)) ^ *s) * 277803737u; return f32((w >> 22u) ^ w) * 2.3283064e-10; }
/** x = how far up its jet this is, from 0 to 1 at the ragged rim, y = place across the sheet, 1 at its face, z = which way the jet goes. */
fn splash_form(v: vec3f, a: vec4f, b: vec4f) -> vec3f {
  let way = v.z / (v.y + 0.35); let side = v.z / a.w; let from_middle = max(1.0 - side * side, 0.0);
  let jet = 0.62 * splash_noise(vec3f(way * 4.2, b.y, 1.5)) + 0.38 * splash_noise(vec3f(way * 12.0, b.y, 7.5));
  let top = max(from_middle * (0.72 + 0.95 * jet), 0.02);
  let middle = 0.12 * splash_noise(vec3f(way * 3.0, v.y * 2.2, b.y + 20.5)) - 0.1 * v.y; let up = v.y / top;
  return vec3f(up, (v.x - middle) / mix(0.13, 0.04, min(up, 1.0)), way);
}
/** White water from 0 to 1. Threads run along the way of the drops. */
fn splash_thick(v: vec3f, now: splash_Now, a: vec4f, b: vec4f, octaves: i32) -> f32 {
  var water = 0.0; var mist = 0.0;
  // First the water, then the fine spray, which falls slower, so it hangs above the rest. One place for each call: a shader with more of them takes seconds longer to build.
  for (var part = 0; part < select(1, 2, b.z > 0.0); part++) {
    let m = v - select(vec3f(0.0), vec3f(-0.05, 0.45 * now.shift.y / now.size, 0.0), part == 1); if (m.y < 0.0) { continue; }
    let e = splash_form(m, a, b); let wall = abs(vec3f(v.x * ${(1 / ACROSS).toPrecision(8)}, m.y * ${(1 / UP).toPrecision(8)}, v.z / a.w));
    // The spray is gone before it reaches a wall of the box, or it would end in a straight edge.
    let soft = (1.0 - smoothstep(0.55, 1.35, e.x)) * exp(-0.09 * e.y * e.y) * smoothstep(1.0, 0.55, wall.x) * smoothstep(1.0, 0.8, wall.y) * smoothstep(1.0, 0.8, wall.z);
    if (select(e.x >= 1.0 || abs(e.y) >= 1.5, soft < 0.03, part == 1)) { continue; }
    var n = 0.0; var w = 0.52; var u = select(vec3f(e.z * 15.0, m.y * 3.4 + b.y, m.x * 13.0), vec3f(e.z * 9.0, m.y * 6.0 + b.y, m.x * 9.0), part == 1);
    for (var k = 0; k < select(octaves, 2, part == 1); k++) { let x = splash_noise(u); n += select(w * (1.0 - 2.0 * abs(x)), 2.5 * w * x, part == 1); u = splash_turn(u) * 2.15 + 9.7; w *= 0.62; }
    if (part == 0) {
      let whole = (1.0 - e.x * e.x * e.x) * (1.0 - e.y * e.y * 0.444); let torn = mix(0.25, 1.45, smoothstep(0.0, 0.8, now.part)) * (0.35 + 0.65 * e.x);
      water = clamp(mix(3.4, 1.9, e.x) * (whole - torn * (1.0 - n)), 0.0, 1.0) * smoothstep(1.0, 0.8, now.part);
    } else { mist = 0.2 * b.z * soft * clamp(0.45 + n, 0.0, 1.0) * smoothstep(0.03, 0.25, now.part) * smoothstep(0.85, 0.35, now.part); }
  }
  return max(water, mist);
}
/** A direction in 30 bits, and one that says what was met. */
fn splash_pack(n: vec3f, drop: u32) -> u32 {
  var q = n.xz / (abs(n.x) + abs(n.y) + abs(n.z)); if (n.y < 0.0) { q = (1.0 - abs(q.yx)) * select(vec2f(-1.0), vec2f(1.0), q >= vec2f(0.0)); }
  let u = vec2u(clamp((q * 0.5 + 0.5) * 32767.0 + 0.5, vec2f(0.0), vec2f(32767.0))); return u.x | (u.y << 15u) | (drop << 30u);
}
fn splash(o: vec3f, d: vec3f, tmax: f32, time: f32, any_hit: bool, a: vec4f, b: vec4f) -> TracedHit {
  let miss = TracedHit(INF, 0u); let now = splash_now(time, a, b); if (now.part >= 1.0) { return miss; }
  // From here on in the cloud of speeds.
  let p = (o + now.shift) / now.size; let q = d / now.size; let inv = 1.0 / select(q, vec3f(1e-12), abs(q) < vec3f(1e-12));
  let lift = select(0.0, 0.45 * now.shift.y / now.size, b.z > 0.0);
  let lo = vec3f(-${ACROSS}, max(0.0, (now.shift.y - ${UNDER} * now.high) / now.size), -a.w); let hi = vec3f(${ACROSS}, ${UP} + lift, a.w);
  let n0 = min((lo - p) * inv, (hi - p) * inv); let n1 = max((lo - p) * inv, (hi - p) * inv); let t0 = max(max(n0.x, n0.y), max(n0.z, 0.0)); let t1 = min(min(n1.x, n1.y), min(n1.z, tmax)); if (t0 >= t1) { return miss; }
  var limit = t1; var normal = vec3f(0.0); var met = 0u;
  // Drops, large ones and then small ones. Each has a cell of its own, so a ray walks from cell to cell. Nobody misses their shadows.
  for (var level = 0; level < select(2, 0, any_hit); level++) {
    if (b.w <= 0.0) { break; }
    let cells = select(24.0, 58.0, level == 1); let P = p * cells; let Q = q * cells; let step = sign(Q); let each = abs(inv) / cells;
    var t = t0; var cell = floor(P + Q * (t0 + 1e-5 * (t1 - t0))); var next = ((cell + max(step, vec3f(0.0))) - P) * inv / cells; next = select(next, vec3f(INF), step == vec3f(0.0));
    for (var i = 0; i < select(130, 60, level == 0); i++) {
      if (t >= limit) { break; }
      let c = vec3i(cell) + level * 1000 + i32(b.y * 16.0); let chance = 0.5 + 0.5 * splash_hash(c);
      if (chance < 0.75 * b.w) {
        let j = vec3f(splash_hash(c + vec3i(311, 0, 0)), splash_hash(c + vec3i(0, 523, 0)), splash_hash(c + vec3i(0, 0, 727)));
        // Drops come in strings along the threads that they tore from, with few in between. This one look refuses most cells.
        let at = (cell + 0.5 + 0.3 * j) / cells; let string = 0.06 + 0.94 * smoothstep(0.25, 0.85, 1.0 - 2.4 * abs(splash_noise(vec3f(at.z / (at.y + 0.35) * 15.0, at.y * 3.4 + b.y, at.x * 13.0))));
        var e = vec3f(9.0); if (chance < 0.75 * b.w * string) { e = splash_form(at, a, b); } let near = 1.0 - e.y * e.y / 7.0;
        // Drops tear off at the rim first.
        if (e.x < 1.2 && near > 0.0 && chance < 0.75 * b.w * near * string * smoothstep(0.0, 0.5, now.part + 0.5 * e.x - 0.25)) {
          let fly = (cell + 0.5) / cells - vec3f(0.0, 2.0 * now.shift.y / max(now.age * a.z, 1e-6), 0.0); let fast = length(fly); let along = fly / max(fast, 1e-6); let long = 1.0 + 3.6 * min(fast, 1.2);
          let small = 0.5 + 0.5 * j.x * j.y; let radius = min(now.high * select(0.0085, 0.0034, level == 1) * mix(0.3, 1.0, small * small) / now.size * cells, 0.46 / long);
          let middle = cell + 0.5 + 0.98 * j * (0.5 - radius * long); let squeeze = 1.0 / long - 1.0;
          var s = P - middle; var r = Q; s += along * dot(s, along) * squeeze; r += along * dot(r, along) * squeeze;
          let A = dot(r, r); let B = dot(s, r); let D = B * B - A * (dot(s, s) - radius * radius);
          if (D > 0.0) { let h = (-B - sqrt(D)) / A; if (h > 1e-4 * t1 && h < limit) { limit = h; let w = s + r * h; normal = normalize(w + along * dot(w, along) * squeeze); met = 1u; break; } }
        }
      }
      if (next.x < next.y && next.x < next.z) { t = next.x; next.x += each.x; cell.x += step.x; } else if (next.y < next.z) { t = next.y; next.y += each.y; cell.y += step.y; } else { t = next.z; next.z += each.z; cell.z += step.z; }
    }
  }
  // White water, met by chance. Light goes deeper into it than sight does, because drops send most of it on.
  // Once met, four more looks around the place tell which way the water faces.
  var dice = splash_dice(o, d); var t = t0; let most = length(d) * select(60.0, 12.0, any_hit) / now.high / (1.0 + 3.0 * now.part * now.part); var look = 0; var here = 0.0; var slope = vec3f(0.0); let h = 0.022;
  for (var i = 0; i < select(70, 24, any_hit); i++) {
    if (look == 0) { t -= log(1.0 - splash_roll(&dice)) / most; if (t >= limit) { break; } }
    let c = splash_thick(p + q * t + h * vec3f(f32(look == 2), f32(look == 3), f32(look == 4)), now, a, b, select(select(4, 2, look > 0), 1, any_hit));
    if (look == 0) { if (splash_roll(&dice) < c) { if (any_hit) { return TracedHit(t, 0u); } look = 1; i = 0; } continue; }
    if (look == 1) { here = c; } else { slope += (c - here) * vec3f(f32(look == 2), f32(look == 3), f32(look == 4)); }
    look++; if (look > 4) { limit = t; met = 2u; normal = normalize(-slope - 0.25 * normalize(d) + 0.2 * (vec3f(splash_roll(&dice), splash_roll(&dice), splash_roll(&dice)) - 0.5)); break; }
  }
  if (met == 0u) { return miss; } return TracedHit(limit, splash_pack(normal, met - 1u));
}
fn splash_at(prim: u32, p: vec3f, time: f32, a: vec4f, b: vec4f) -> TracedPoint {
  var q = vec2f(f32(prim & 32767u), f32((prim >> 15u) & 32767u)) / 32767.0 * 2.0 - 1.0; var n = vec3f(q.x, 1.0 - abs(q.x) - abs(q.y), q.y);
  if (n.y < 0.0) { let w = (1.0 - abs(n.zx)) * select(vec2f(-1.0), vec2f(1.0), n.xz >= vec2f(0.0)); n = vec3f(w.x, n.y, w.y); }
  return TracedPoint(normalize(n), vec4f(f32(prim >> 30u), 0.0, 0.0, 0.0));
}
fn splash_moved(prim: u32, p: vec3f, time: f32, dt: f32, a: vec4f, b: vec4f) -> vec3f {
  let now = splash_now(time, a, b); let v = (p + now.shift) / now.size * a.z; let g = vec3f(-0.5 * b.x, 0.5, 0.0) * ${GRAVITY}.0; let past = max(now.age - dt, 0.0);
  return v * (now.age - past) - g * (now.age * now.age - past * past);
}`;
/** Drops are smooth and white water is matt. */
export const SPLASH_LOOK: SurfaceProgram = {
  id: 'splash_look',
  wgsl: /* wgsl */ `fn splash_look(s: ptr<function, Surface>, a: vec4f, b: vec4f) { (*s).roughness = mix(0.3, 0.9, (*s).data.x); }`,
};

/** Speed that reaches `height`, and how long a burst of that height can be seen. */
const speedTo = (height: number): number => Math.sqrt(2 * GRAVITY * height);
export const splashLasts = (height: number): number => (LAST * speedTo(height)) / GRAVITY;

/** The moments when the highest crests of a sea reach a place, the highest first, at least `apart` seconds from each other. */
export function crestsAt(sea: Sea, x: number, z: number, duration: number, most: number, apart: number): { readonly t: number; readonly height: number }[] {
  const n = Math.max(24, Math.round(duration * 12)), h = Array.from({ length: n }, (_, k) => sea.height(x, z, (k / n) * duration, sea.options.waveLength / 6) - sea.level), out: { t: number; height: number }[] = [];
  const tops = h.map((height, k) => ({ height, t: (k / n) * duration })).filter(({ height }, k) => height >= h[(k + 1) % n] && height > h[(k + n - 1) % n]).sort((a, b) => b.height - a.height);
  for (const o of tops) { if (out.length >= most) break; if (out.every((c) => { const d = Math.abs(c.t - o.t); return Math.min(d, duration - d) >= apart; })) out.push(o); }
  return out;
}

export const splash = defineGenerator({
  id: 'surroundings.splash', version: '1.0.0', category: 'surroundings',
  title: 'Splash',
  summary: 'White water that shoots up where a wave hits a rock, a wall or a hull: a sheet that tears into threads and drops, which fall back on their own curves.',
  notes: 'Put its foot at the waterline of the side that the waves hit. Connect the output `sea` of `surroundings.sea`: then each burst starts when a high crest arrives, at the height of that crest, and 0° is the way of the waves. Without it the bursts are spread evenly over the scene. The lamps and the sky of the scene light it, so it needs no light of its own. Use two or three with different `x`, `z`, `height` and `start` for a long rock. A burst of 12 m lasts 3.4 seconds: a scene that is shorter cuts it off. One unit is taken as one centimetre.',
  tags: ['splash', 'spray', 'surf', 'wave', 'water', 'foam', 'rock', 'storm', 'drops', 'fountain', 'sea', 'breaker'], temporal: 'closed-form', cost: { cookMs: 3, instances: 2 },
  params: {
    height: p.float(1200, { min: 1, max: 100000, scale: 'log', group: 'Burst', description: 'How high the water shoots, in scene units. A storm throws it two to four times as high as its waves.' }),
    width: p.float(1, { min: 0.1, max: 3, group: 'Burst', description: 'How far it spreads along the wall, against its height.' }),
    direction: p.float(0, { min: -360, max: 360, unit: '°', group: 'Burst', description: 'Where the wave goes that hits the rock. With a sea connected 0 is the way of its waves, else 0 is to the right and 90 away from the usual camera.' }),
    times: p.int(2, { min: 1, max: 4, group: 'Burst', description: 'Bursts in one loop of the scene.' }),
    start: p.float(0, { min: -600, max: 600, unit: 's', group: 'Burst', description: 'Makes all bursts later. With a sea connected 0 is when the crest arrives.' }),
    drops: p.float(0.6, { min: 0, max: 1, group: 'Look', description: 'How many single drops fly beside the white water.' }),
    mist: p.float(0.3, { min: 0, max: 1, group: 'Look', description: 'Fine spray that hangs in the air. Much of it looks like smoke.' }),
    wind: p.float(0.15, { min: -2, max: 2, group: 'Look', description: 'How strongly the air takes the water along with the wave. 1 is as strong as its weight.' }),
    color: p.color([0.8, 0.885, 0.945], { group: 'Look', description: 'Colour of the white water.' }),
    x: p.float(0, { min: -1000000, max: 1000000, group: 'Place' }), y: p.float(0, { min: -1000000, max: 1000000, group: 'Place', description: 'Height of the foot. With a sea connected it is added to the height of the crest.' }), z: p.float(0, { min: -1000000, max: 1000000, group: 'Place' }),
  },
  examples: { storm: { height: 2400, width: 1.1, mist: 0.5, wind: 0.3 }, 'garden pond': { height: 30, width: 0.7, mist: 0, drops: 0.9, wind: 0 }, fountain: { height: 300, width: 0.35, mist: 0.1, times: 4, wind: 0 } },
  inputs: { sea: { type: 'sea', optional: true, description: 'From `surroundings.sea`. Its crests give the moments.' } }, outputs: { scene: { type: 'scene' } },
  cook({ params: q, inputs, context }) {
    const D = Math.max(context.duration, 0.1), sea = inputs.sea as Sea | undefined, r = context.random.stream('bursts'), lasts = splashLasts(q.height);
    const crests = sea ? crestsAt(sea, q.x, q.z, D, q.times, Math.min(0.45 * lasts, D / (q.times + 1))) : Array.from({ length: q.times }, (_, i) => ({ t: (i * D) / q.times, height: 0 }));
    const top = Math.max(1e-6, ...crests.map((c) => c.height)), along = (q.direction * Math.PI) / 180 + (sea?.options.direction ?? 0);
    const water: Material = { name: 'splash', baseColor: q.color as Vec3, metallic: 0, roughness: 0.9, ior: 1.33, finish: { program: SPLASH_LOOK } };
    const instances: InstanceSet[] = crests.map((c, i) => {
      // Lower crests throw less, and no two bursts are the same.
      const strong = (sea ? 0.35 + (0.65 * Math.max(0, c.height)) / top : i === 0 ? 1 : r.range(0.65, 0.95)), H = q.height * strong, v = speedTo(H), rise = v / GRAVITY, last = splashLasts(H), size = v * (last + EARLY * rise), blown = 0.5 * q.wind * GRAVITY * last * last, wide = 0.42 * q.width;
      const shape: TracedShape = {
        kind: 'traced', program: { id: ID, wgsl: SPLASH_WGSL }, storage: [], moves: true,
        min: [-ACROSS * size + Math.min(0, blown), -UNDER * H, -wide * size], max: [ACROSS * size + Math.max(0, blown), (q.mist > 0 ? 2.5 : 1.42) * H, wide * size],
        a: [(((c.t + q.start) % D) + D) % D, D, v, wide], b: [q.wind, Math.floor(r.range(0, 60)) + 0.25, q.mist, q.drops],
      };
      return fixed(`splash ${i + 1}`, shape, water, [xform().translate(q.x, (sea ? sea.level + 0.6 * c.height : 0) + q.y, q.z).rotateY(along)]);
    });
    return { outputs: { scene: { kind: 'scene', lights: [], instances } } };
  },
});
