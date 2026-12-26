import { defineGenerator, p, xform, type AreaLight, type InstanceSet, type Material, type Vec3, type Xform } from '@genesis/sdk';
import { fixed } from '../instances.ts';
import { roundBox } from '../shapes/solids.ts';
import { kelvin } from '../studio/lighting.ts';
import { stock } from '../surface/stock.ts';
import { hang, sheer } from './curtain.ts';
import { bowl, curvedChair, framedPrint, ovalTable } from './furniture.ts';
import { oldPaint } from './paint.ts';
import { panelledWall } from './wall.ts';

/** Towards -z the pale house across the yard, and towards +z the rest of the room. a = [yard, room, _, _], b = [colour of the room, _]. */
const AROUND = /* wgsl */ `
fn environment(d: vec3f, a: vec4f, b: vec4f) -> vec3f {
  let y = d.y / max(-d.z, 0.05); let x = d.x / max(-d.z, 0.05);
  let soft = vec2f(0.006); let c = abs(fract(vec2f(x * 9.5 + 0.12, y * 7.2 + 0.40)) - 0.5); let e = vec2f(0.17, 0.27);
  let pane = smoothstep(e + soft * 9.5, e - soft * 9.5, c); let window = pane.x * pane.y * (0.75 + 0.25 * smoothstep(0.0, 0.05, abs(c.x)));
  let wall = mix(vec3f(0.98, 0.94, 0.92), vec3f(0.72, 0.68, 0.80), 0.5 + 0.5 * sin(x * 13.0 + 2.0 * sin(y * 9.0)));
  let house = mix(wall, vec3f(0.30, 0.29, 0.40), window * 0.8);
  let yard = mix(house, vec3f(1.75, 1.72, 1.78), smoothstep(0.17, 0.22, y + 0.02 * sin(x * 7.0)));
  return mix(yard * a.x, b.xyz * a.y * (0.85 + 0.25 * d.x * -1.0 + 0.2 * d.y), smoothstep(-0.05, 0.1, d.z));
}`;

export const quietRoom = defineGenerator({
  id: 'surroundings.quiet-room', version: '1.0.0', category: 'surroundings',
  title: 'Quiet old room',
  summary: 'An old panelled room in few greys: sun through thin curtains draws the window on a dark floor, a door stands ajar, and a chair is pushed back from a small table.',
  notes: 'Made to be looked at straight on. The wall is the plane z = 0, the floor y = 0, and the free floor reaches from there to z = 6000. A camera at x 0, y 1000, z 5300 that looks level, with 50 mm and a picture of 6 to 5, shows it all. It brings its own light. All sizes are real millimetres times metre/1000. Turn table and chair off and put your own thing into the light: the sun meets the floor about 500 to 1500 in front of the window.',
  tags: ['room', 'interior', 'window', 'curtain', 'sunlight', 'quiet', 'old', 'painting', 'door', 'light', 'still'], temporal: 'static', cost: { cookMs: 150, triangles: 420000, instances: 80 },
  params: {
    metre: p.float(1000, { min: 0.1, max: 100000, scale: 'log', group: 'Size', description: 'Scene units in one metre.' }),
    furniture: p.bool(true, { group: 'Room', description: 'Table, chair and picture.' }), curtains: p.bool(true, { group: 'Room' }), drawn: p.float(0.82, { min: 0, max: 0.92, group: 'Room', description: 'How far the curtains are pulled to the sides.' }),
    door: p.float(38, { min: 0, max: 100, unit: '°', group: 'Room', description: 'How far the door stands open.' }),
    walls: p.color([0.53, 0.49, 0.465], { group: 'Colour' }), floor: p.color([0.172, 0.133, 0.150], { group: 'Colour' }), accent: p.color([0.082, 0.026, 0.018], { group: 'Colour', description: 'Wood of the furniture and the frame. The one warm colour of the room.' }),
    sun: p.float(25, { min: 0, max: 60, group: 'Light', description: 'Strength of the sunlight.' }), sunHeight: p.float(45, { min: 12, max: 65, unit: '°', group: 'Light', description: 'Lower throws the window further into the room.' }), sunSide: p.float(24, { min: -55, max: 55, unit: '°', group: 'Light', description: 'Positive: the sun stands to the right and the light falls to the left.' }),
    softness: p.float(1.0, { min: 0.3, max: 8, unit: '°', group: 'Light', description: 'Width of the sun. More gives softer edges on the floor.' }), warmth: p.float(3250, { min: 2000, max: 9000, unit: 'K', group: 'Light' }),
    sky: p.float(1, { min: 0, max: 10, group: 'Light', description: 'Soft light from the window.' }), glow: p.float(1, { min: 0, max: 10, group: 'Light', description: 'Light that the sunny floor gives back. It makes the wall bright round the window.' }), room: p.float(1, { min: 0, max: 10, group: 'Light', description: 'Soft light from the rest of the room. It gives the wall its tone.' }),
  },
  inputs: {}, outputs: { scene: { type: 'scene' } },
  cook({ params: q, context }) {
    const k = q.metre / 1000, at = (): Xform => xform().scale(k), out = (v: Vec3): Vec3 => [v[0] * k, v[1] * k, v[2] * k], deg = Math.PI / 180, side = 2700, tall = 3050, front = 6400, thick = 430;
    const paint = oldPaint({ color: q.walls as Vec3 }), ceiling = oldPaint({ color: [0.56, 0.53, 0.51] }), instances: InstanceSet[] = [], add = (name: string, w: number, h: number, d: number, m: Material, x: number, y: number, z: number): void => { instances.push(fixed(name, roundBox(w, h, d, 0), m, [at().translate(x, y, z)])); };
    const a = q.accent as Vec3, dark = (v: number): Vec3 => [a[0] * v, a[1] * v, a[2] * v], polished = (grain: 'x' | 'y'): Material => ({ ...stock.walnut({ color: a, grain, polish: 0.7 }), coat: 0.35, coatRoughness: 0.22 });
    const win = { x: 1080, width: 1120, height: 1700, sill: 680 };
    instances.push(...panelledWall(at, { width: 2 * side, height: tall, thick, panel: 900, paint, wood: stock.oak({ color: q.floor as Vec3 }), door: { x: -1340, width: 880, height: 2080, open: q.door, hinge: 'left' }, window: win }));
    add('right wall', 100, tall, front, paint, side + 50, 0, front / 2); add('left wall', 100, tall, front, paint, -side - 50, 0, front / 2); add('ceiling', 2 * side + 200, 60, front, ceiling, 0, tall, front / 2);
    // Wide old boards run towards the viewer.
    const wide = 205, rows = Math.ceil((2 * side) / wide), r = context.random.stream('boards'), floor = q.floor as Vec3, second: Vec3 = [floor[0] * 0.90, floor[1] * 0.90, floor[2] * 0.97];
    instances.push(fixed('floor boards', roundBox(wide - 0.7, 28, front + 3600, 1.2), { ...oldPaint({ color: floor, second, roughness: 0.6 }), name: 'old boards' }, Array.from({ length: rows }, (_, i) => at().translate(-side + wide * (i + 0.5), -28 - 0.5 * r.next(), (front - 3600) / 2))));
    add('under the floor', 2 * side + 400, 20, front + 4200, { name: 'gap', baseColor: [0.012, 0.009, 0.009], metallic: 0, roughness: 1 }, 0, -50, 1200);
    // The next room lies in shade, with a weak light from its own window on the left.
    const L = -3300, R = 180, B = -3400;
    add('next room, far wall', R - L, tall, 100, paint, (L + R) / 2, 0, B); add('next room, right wall', 100, tall, -B - thick, paint, R, 0, (B - thick) / 2); add('next room, left wall', 100, tall, -B, paint, L, 0, B / 2); add('next room, ceiling', R - L, 60, -B, ceiling, (L + R) / 2, tall, B / 2);

    if (q.curtains) instances.push(...hang(at().translate(win.x, 34, 62), { pair: true, width: 1250, height: 2480, drawn: q.drawn, uneven: 0.16, tie: 0.30, folds: 7, fullness: 2.05 }, sheer({ color: [0.84, 0.785, 0.67], openness: 0.24, translucency: 0.5 }), (n) => context.random.stream(n)));
    if (q.furniture) {
      const table = (): Xform => at().translate(-190, 0, 400), chair = (): Xform => at().translate(-640, 0, 760).rotateY(2.05);
      instances.push(...ovalTable(table, polished('x'), polished('y')), ...curvedChair(chair, polished('y'), { name: 'black horsehair', baseColor: [0.016, 0.013, 0.013], metallic: 0, roughness: 0.62 }));
      instances.push(...framedPrint(() => at().translate(-180, 1500, 2), 300, 370, { ...polished('x'), baseColor: dark(0.8) }, stock.paper({ color: [0.60, 0.565, 0.51] }), stock.paper({ color: [0.33, 0.30, 0.27] })));
      instances.push(fixed('bowl', bowl(78, 62), { name: 'white china', baseColor: [0.66, 0.64, 0.61], metallic: 0, roughness: 0.4, coat: 0.7, coatRoughness: 0.12 }, [table().translate(120, 738, -40)]), fixed('letter', roundBox(150, 1.2, 205, 0.4), stock.paper({ color: [0.66, 0.63, 0.57] }), [table().translate(-140, 738.2, 80).rotateY(0.45)]));
    }

    const e = q.sunHeight * deg, s = q.sunSide * deg, toSun: Vec3 = [Math.cos(e) * Math.sin(s), Math.sin(e), -Math.cos(e) * Math.cos(s)], far = 40000, rad = far * Math.tan((q.softness * deg) / 2), times = (c: Vec3, i: number): Vec3 => [c[0] * i, c[1] * i, c[2] * i], goal: Vec3 = [win.x, win.sill + win.height / 2, -thick];
    const lamp = (name: string, position: Vec3, target: Vec3, w: number, h: number, radiance: Vec3, falloff = 0): AreaLight => ({ name, shape: 'rect', position: out(position), target: out(target), size: [w * k, h * k], radiance, falloff, visible: false });
    const lights: AreaLight[] = [
      { name: 'sun', shape: 'disc' as const, position: out([goal[0] + toSun[0] * far, goal[1] + toSun[1] * far, goal[2] + toSun[2] * far]), target: out(goal), size: [2 * rad * k, 2 * rad * k] as const, radiance: times(kelvin(q.warmth), (q.sun * far * far) / (Math.PI * rad * rad)), falloff: 0, visible: false },
      lamp('sky in the window', [win.x, goal[1], -thick - 20], [win.x, goal[1] - 300, 2000], win.width, win.height, times([0.93, 0.95, 1.10], 9.4 * q.sky)),
      lamp('rest of the room', [-2300, 1900, 6300], [300, 900, 0], 1800, 1900, times([0.99, 0.96, 1.10], 7.4 * q.room), 0.6),
      // What the sunny floor and the curtains give back to the wall. It is what makes the wall bright round the window and lets it fade towards the corners.
      lamp('glow of the floor', [win.x - 420, 1200, 2300], [win.x - 260, 1130, 0], 2100, 1100, times([1.12, 1.0, 0.88], 13.5 * q.glow), 0.8),
      lamp('window of the next room', [-3200, 1500, -1900], [0, 1000, -2300], 900, 1500, times([0.95, 0.95, 1.08], 0.35 * q.room), 0.3),
    ].filter((l) => l.radiance[1] > 0);
    return { outputs: { scene: { kind: 'scene', lights, instances, environment: { wgsl: AROUND, a: [0.17 * q.sky, 0.10 * q.room, 0, 0], b: [1.0, 0.95, 0.96, 0] } } } };
  },
});
