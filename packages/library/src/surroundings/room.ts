import { extrude, tube, type Outline } from '@genesis/geometry';
import { defineGenerator, p, xform, type AreaLight, type InstanceSet, type Material, type Vec3, type Xform } from '@genesis/sdk';
import { fixed, moving } from '../instances.ts';
import { roundBox, roundCone } from '../shapes/solids.ts';
import { kelvin } from '../studio/lighting.ts';
import { leafBlade } from '../surface/leaf.ts';
import { stock } from '../surface/stock.ts';

/** What the window shows, far out of focus, and the light that the rest of the room sends back. a = [garden, room, sun height 0 to 1, _], b = [colour of the walls, _]. */
const OUTSIDE = /* wgsl */ `
fn environment(d: vec3f, a: vec4f, b: vec4f) -> vec3f {
  let room = b.xyz * a.y * (0.75 + 0.35 * d.y);
  let q = vec2f(d.z / max(-d.x, 0.05), d.y / max(-d.x, 0.05));
  let hills = 0.10 + 0.05 * sin(q.x * 3.1 + 0.6) + 0.035 * sin(q.x * 7.3 + 2.0) + 0.02 * sin(q.x * 17.0);
  let light = mix(vec3f(0.16, 0.24, 0.07), vec3f(0.30, 0.36, 0.13), 0.5 + 0.5 * sin(q.x * 5.0 + sin(q.y * 11.0) * 1.3) * cos(q.y * 9.0 + q.x * 3.0));
  let sky = mix(vec3f(1.0, 0.93, 0.82), vec3f(0.62, 0.80, 1.05), smoothstep(0.0, 0.9, q.y));
  return mix(room, a.x * mix(light, sky, smoothstep(-0.03, 0.05, q.y - hills)), smoothstep(-0.12, -0.3, d.x));
}
// The same without leaves and hills, for what mirrors nothing.
fn environment_soft(d: vec3f, a: vec4f, b: vec4f) -> vec3f {
  let room = b.xyz * a.y * (0.75 + 0.35 * d.y); let q = d.y / max(-d.x, 0.05);
  let out = mix(vec3f(0.23, 0.30, 0.10), mix(vec3f(1.0, 0.93, 0.82), vec3f(0.62, 0.80, 1.05), smoothstep(0.0, 0.9, q)), smoothstep(-0.35, 0.55, q));
  return mix(room, a.x * out, smoothstep(-0.2, -0.75, d.x));
}`;

const TOPS = ['oak', 'walnut', 'pine', 'marble', 'granite', 'concrete', 'white'] as const;
const WOODS = { oak: stock.oak, walnut: stock.walnut, pine: stock.pine } as const;

export const room = defineGenerator({
  id: 'surroundings.room', version: '1.0.0', category: 'surroundings',
  title: 'Room with a window',
  summary: 'The corner of a real room for still lifes and everyday things: a table by a window, sunlight that falls through it, the shadows of leaves that move in the wind, plain walls and a wooden floor.',
  notes: 'The table top lies at y = `top`, which is 0, so a thing with y = 0 stands on the table. Its middle is at x = 0, z = 0, and it is 1400 mm wide and 800 mm deep. The window is on the left, and the sun shines through it onto the middle of the table, from slightly behind. The camera belongs in front, at +Z (azimuth −90 of camera.orbit, −60 to −130 stays inside), 300 to 2000 mm from the table and up to 1500 mm above it. It brings its own light, so leave out other studio lights. All sizes are real: set `metre` to the units that make one metre, 1000 where metresPerUnit is 0.001.',
  tags: ['room', 'interior', 'kitchen', 'table', 'window', 'sunlight', 'still life', 'breakfast', 'home', 'wall', 'light'], temporal: 'closed-form', cost: { cookMs: 40, triangles: 90000, instances: 130 },
  params: {
    metre: p.float(1000, { min: 0.1, max: 100000, scale: 'log', group: 'Size', description: 'Scene units in one metre. 1000 for scenes in millimetres.' }),
    top: p.float(0, { min: -100000, max: 100000, group: 'Size', description: 'Height y of the table top, in scene units.' }),
    table: p.choice('oak', [...TOPS, 'none'], { group: 'Room', description: 'Material of the table. With none there is no table, and the floor lies at `top`.' }),
    walls: p.color([0.62, 0.575, 0.5], { group: 'Room', description: 'Colour of the walls. They colour the light of the whole room.' }),
    sun: p.float(16, { min: 0, max: 80, group: 'Light', description: 'Strength of the sunlight. 0 is an overcast day.' }),
    sunHeight: p.float(30, { min: 14, max: 48, unit: '°', group: 'Light', description: 'Low is morning or evening with long shadows.' }),
    sunSide: p.float(18, { min: -35, max: 24, unit: '°', group: 'Light', description: 'Positive: the sun stands a little behind the things and draws their edges. Negative: it lights their front. The window moves with it.' }),
    warmth: p.float(4300, { min: 1900, max: 7000, unit: 'K', group: 'Light', description: 'Colour of the sun. 2500 is a sunset, 5500 is noon.' }),
    sky: p.float(1, { min: 0, max: 10, group: 'Light', description: 'Soft light from the window.' }),
    bounce: p.float(1, { min: 0, max: 10, group: 'Light', description: 'Light that the rest of the room sends back into the shadows. Lower is more dramatic.' }),
    leaves: p.float(0.5, { min: 0, max: 1, group: 'Light', description: 'Leaves in front of the window. Their shadows play on the table.' }),
    wind: p.float(0.5, { min: 0, max: 2, group: 'Light' }),
  },
  inputs: {}, outputs: { scene: { type: 'scene' } },
  cook({ params: q, context }) {
    // Everything is built in millimetres with the table top at 0, and then scaled as a whole.
    const k = q.metre / 1000, at = (): Xform => xform().translate(0, q.top, 0).scale(k), out = (v: Vec3): Vec3 => [v[0] * k, v[1] * k + q.top, v[2] * k];
    const none = q.table === 'none', deg = Math.PI / 180, left = -1150, back = -820, floor = none ? 0 : -740, ceiling = floor + 6500, front = 3600, right = 3400;
    const e = q.sunHeight * deg, side = q.sunSide * deg, toSun: Vec3 = [-Math.cos(e) * Math.cos(side), Math.sin(e), -Math.cos(e) * Math.sin(side)];
    // The ray from the sun to the middle of the table goes through the middle of a pane, beside the post, so no bar throws its shadow on the subject.
    const reach = left / toSun[0], glazed = (left - 120) / toSun[0], W = 860, H = 1080, cz = Math.max(back + W / 2 + 70, toSun[2] * glazed + W * 0.23), cy = Math.max(floor + 760 + H / 2, (none ? 60 : 0) + H / 2 + 60, toSun[1] * glazed + 25);
    const instances: InstanceSet[] = [], add = (name: string, shape: Parameters<typeof fixed>[1], m: Material, places: readonly Xform[]): void => { instances.push(fixed(name, shape, m, places)); };
    const plaster = stock.plaster({ color: q.walls as Vec3 }), white: Material = { name: 'white paint', baseColor: [0.76, 0.745, 0.71], metallic: 0, roughness: 0.42, coat: 0.3, coatRoughness: 0.3 };

    // The outline of a wall lies in the plane of extrude, which is x to the right and y up. Turned, x runs along the wall.
    const rect = (x0: number, y0: number, x1: number, y1: number): Outline => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    const thick = 230, wall = extrude({ outer: rect(back - 300, floor - 40, front, ceiling), holes: [rect(cz - W / 2, cy - H / 2, cz + W / 2, cy + H / 2)] }, { y0: 0, y1: thick, bevel: 0 });
    add('wall with the window', wall, plaster, [windowWall(at(), left)]);
    add('back wall', roundBox(right - left + 600, ceiling - floor, 200, 1), plaster, [at().translate((right + left) / 2, floor, back - 100)]);
    const F = 46, D = 52, bar = (w: number, h: number, d: number): ReturnType<typeof roundBox> => roundBox(d, h, w, 3), x = left - 120;
    add('window posts', bar(F, H, D), white, [-1, 1].map((s) => at().translate(x, cy - H / 2, cz + s * (W - F) / 2)));
    add('window rails', bar(W, F, D), white, [cy - H / 2, cy + H / 2 - F].map((y) => at().translate(x, y, cz)));
    add('middle post', bar(58, H - 2 * F, D), white, [at().translate(x, cy - H / 2 + F, cz)]);
    add('glazing bars', bar(W - 2 * F, 24, 30), white, [1, 2].map((i) => at().translate(x, cy - H / 2 + (H * i) / 3 - 12, cz)));
    add('sill', roundBox(270, 30, W + 130, 6), white, [at().translate(left - 60, cy - H / 2 - 30, cz)]);
    add('skirting', roundBox(right - left, 95, 18, 3), white, [at().translate((right + left) / 2, floor, back + 9)]);
    add('skirting under the window', roundBox(18, 95, front - back, 3), white, [at().translate(left + 9, floor, (front + back) / 2)]);

    const plank = 145, rows = Math.ceil((front - back) / plank), boards = Array.from({ length: rows * 3 }, (_, i) => at().translate(left + 1050 + (i % 3) * 2200 - (Math.floor(i / 3) % 4) * 520, floor - 22, back + plank * (Math.floor(i / 3) + 0.5)));
    add('floor boards', roundBox(2198, 22, plank - 0.8, 1), stock.oak({ color: [0.36, 0.215, 0.11], polish: 0.5 }), boards);
    add('under the floor', roundBox(right - left + 3000, 20, front - back + 400, 1), { name: 'gap', baseColor: [0.03, 0.02, 0.014], metallic: 0, roughness: 1 }, [at().translate(right / 2, floor - 43, (front + back) / 2)]);

    if (!none) {
      const TW = 1400, TD = 800, T = 30, kind = q.table as (typeof TOPS)[number], wood = kind in WOODS ? WOODS[kind as keyof typeof WOODS] : null;
      const n = 7, w = TD / n;
      if (wood) add('table top', roundBox(TW, T, w - 0.3, 1.1), wood({ polish: 0.55 }), Array.from({ length: n }, (_, i) => at().translate(0, -T, (i - (n - 1) / 2) * w)));
      else add('table top', roundBox(TW, T, TD, 4), kind === 'white' ? white : stock[kind as 'marble' | 'granite' | 'concrete'](), [at().translate(0, -T, 0)]);
      const legs = wood ? wood({ grain: 'y' }) : stock.oak({ grain: 'y' }), rail = wood ? wood() : stock.oak();
      add('legs', roundCone(17, 29, -floor - T, 2), legs, [-1, 1].flatMap((a) => [-1, 1].map((b) => at().translate(a * (TW / 2 - 75), floor, b * (TD / 2 - 75)))));
      add('apron', roundBox(TW - 170, 85, 22, 2), rail, [-1, 1].map((b) => at().translate(0, -T - 85, b * (TD / 2 - 75))));
    }

    if (q.leaves > 0) {
      // A branch outside, on the way from the sun to the table. Leaves nearer to the window have sharper shadows.
      const count = Math.round(150 * q.leaves), turn = (2 * Math.PI) / context.duration, blade = leafBlade(78, 36, 0.25), r = context.random.stream('leaves');
      const across: Vec3 = [-Math.sin(side), 0, Math.cos(side)], up: Vec3 = [Math.sin(e) * Math.cos(side), Math.cos(e), Math.sin(e) * Math.sin(side)];
      const middle = (d: number): Vec3 => [toSun[0] * (reach + d), toSun[1] * (reach + d), toSun[2] * (reach + d)];
      const twig = (i: number, u: number): Vec3 => { const h = [0.1, -0.35, 0.62, 0.32][i % 4], d = 420 + 130 * i, m = middle(d), s = -760 + u * [1050, 760, 900, 1250][i % 4], v = h * 640 + 250 * u * [-0.8, 0.9, -1.2, 0.3][i % 4] + 40 * Math.sin(u * 7 + i); return [m[0] + across[0] * s + up[0] * v, m[1] + across[1] * s + up[1] * v, m[2] + across[2] * s + up[2] * v]; };
      const sway = (t: number, phase: number, n: number): number => q.wind * (Math.sin(t * turn * n + phase) * 0.7 + Math.sin(t * turn * (n + 1) + phase * 2.3) * 0.3), slow = Math.max(1, Math.round(context.duration / 5));
      const twigs = 4, bark: Material = { name: 'bark', baseColor: [0.09, 0.06, 0.04], metallic: 0, roughness: 0.9 };
      const bend = (t: number, i: number): Xform => at().translate(0, 14 * sway(t, i * 1.9, slow), 10 * sway(t, i * 1.1 + 2, slow));
      for (let i = 0; i < twigs; i++) instances.push(moving(`twig ${i + 1}`, tube(Array.from({ length: 24 }, (_, j) => twig(i, j / 23)), (u) => 6 - 4.5 * u, 8), bark, 1, (t) => bend(t, i)));
      const each = Array.from({ length: count }, (_, i) => ({ i: i % twigs, u: 0.12 + 0.88 * r.next(), yaw: r.next() * 6.283, pitch: (r.next() - 0.7) * 1.7, roll: (r.next() - 0.5) * 1.6, size: 0.65 + 0.6 * r.next(), phase: r.next() * 6.283 }));
      instances.push(moving('leaves', blade, stock.leaf({ length: 78 }), count, (t, j) => { const l = each[j], f = twig(l.i, l.u); return bend(t, l.i).translate(...f).rotateY(l.yaw + 0.12 * sway(t, l.phase, slow + 1)).rotateZ(l.pitch + 0.2 * sway(t, l.phase, slow)).rotateX(l.roll + 0.3 * sway(t, l.phase + 1, slow + 1)).scale(l.size); }));
    }

    const colour = (c: Vec3, i: number): Vec3 => [c[0] * i, c[1] * i, c[2] * i], far = 30000, half = 0.7 * deg, omega = Math.PI * Math.tan(half) ** 2;
    const lights: AreaLight[] = ([
      { name: 'sun', shape: 'disc', position: out([toSun[0] * far, toSun[1] * far, toSun[2] * far]), target: out([0, 0, 0]), size: [2 * far * Math.tan(half) * k, 2 * far * Math.tan(half) * k], radiance: colour(kelvin(q.warmth), q.sun / omega), falloff: 0, visible: false },
      { name: 'sky in the window', shape: 'rect', position: out([left - thick - 4, cy, cz]), target: out([0, cy, cz]), size: [W * k, H * k], radiance: colour([0.80, 0.93, 1.12], 4.2 * q.sky), falloff: 0, visible: false },
    ] satisfies AreaLight[]).filter((l) => l.radiance[1] > 0);
    const m = Math.max(...q.walls, 0.05);
    return { outputs: { scene: { kind: 'scene', lights, instances, environment: { wgsl: OUTSIDE, a: [3.2 * q.sky + 0.1 * q.sun, 0.5 * q.bounce * (0.4 * q.sky + 0.055 * q.sun), 0, 0], b: [0.35 + (0.65 * q.walls[0]) / m, 0.35 + (0.65 * q.walls[1]) / m, 0.35 + (0.65 * q.walls[2]) / m, 0] } } } };
  },
});
/** Stands the outline of a wall upright: its x runs along +z and its y goes up, with the thickness towards -x. */
const windowWall = (at: Xform, x: number): Xform => at.translate(x, 0, 0).rotateY(-Math.PI / 2).rotateX(Math.PI / 2);
