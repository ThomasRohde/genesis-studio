import { defineGenerator, p, xform, type Material, type Vec3 } from '@genesis/sdk';
import { extrude, lathe, tube } from '@genesis/geometry';
import { fixed, moving, UNIT_SPHERE } from '../instances.ts';
import { metals, F0 } from '../surface/metals.ts';
import { DAY, night, sunDirection, wrapDay } from './day.ts';
import { hourMoments } from './moments.ts';

export const dayRing = defineGenerator({
  id: 'world.day-ring', version: '1.1.0', category: 'world',
  title: 'Ring of the hours', summary: 'A turned bronze ring with 24 marks that carries a small round world. A bead runs around it once a day and stands where the sun stands.',
  tags: ['bronze', 'clock', 'orrery'], temporal: 'closed-form', cost: { cookMs: 20, triangles: 9000, instances: 30 },
  params: {
    radius: p.float(109, { min: 20, max: 300, group: 'Ring' }), width: p.float(5, { min: 1, max: 20, group: 'Ring' }), height: p.float(-9, { min: -100, max: 50, group: 'Ring' }),
    bead: p.float(1.5, { min: 0.2, max: 8, group: 'Bead' }), glow: p.float(5, { min: 0, max: 60, group: 'Bead' }), carriers: p.int(3, { min: 0, max: 8, group: 'Ring', description: 'Curved arms from the ring to the foot of the world.' }), foot: p.float(-54, { min: -120, max: 0, group: 'Ring' }), inner: p.float(100, { min: 10, max: 280, group: 'Ring', description: 'Radius of the world that it carries.' }),
  },
  inputs: {}, outputs: { scene: { type: 'scene' }, events: { type: 'events', description: 'The hours that the bead of the sun passes.' } },
  cook({ params: q, context }) {
    const R = q.radius, w = q.width / 2, t = q.width * 0.2, b = 0.35, dark: Material = { ...metals.darkSteel, name: 'dark bronze', baseColor: [0.2, 0.13, 0.08], roughness: 0.34, anisotropy: 0.3 };
    const ring = lathe([[R - w + b, -t], [R + w - b, -t], [R + w, -t + b], [R + w, t - b], [R + w - b, t], [R + 0.5, t], [R + 0.3, t - 0.4], [R - 0.3, t - 0.4], [R - 0.5, t], [R - w + b, t], [R - w, t - b], [R - w, -t + b], [R - w + b, -t]], 360, 0.5);
    const mark = (l: number, h: number): ReturnType<typeof extrude> => extrude({ outer: [[-l / 2, -h / 2], [l / 2, -h / 2], [l / 2, h / 2], [-l / 2, h / 2]] }, { y0: 0, y1: 0.22 });
    const hours = Array.from({ length: 24 }, (_, i) => i), at = (i: number, r: number): ReturnType<typeof xform> => xform().rotateY((i / 24) * Math.PI * 2).translate(r, q.height + t - 0.02, 0);
    const gold: Material = { ...metals.gold, roughness: 0.2 };
    const arm = tube(Array.from({ length: 25 }, (_, k) => { const a = (k / 24) * Math.PI * 0.5; return [R - (R - q.inner * 0.42) * (1 - Math.cos(a)), q.height - t + (q.foot - 2 - q.height + t) * Math.sin(a), 0] as const; }), (u) => 1.1 - 0.35 * u, 14);
    const instances = [
      fixed('ring', ring, metals.turned('turned bronze', F0.bronze, 0.42), [xform().translate(0, q.height, 0)]),
      fixed('hour marks', mark(1.5, 0.3), gold, hours.filter((i) => i % 6).map((i) => at(i, R + w * 0.58))),
      fixed('quarter marks', mark(1.9, 0.75), gold, hours.filter((i) => i % 6 === 0).map((i) => at(i, R + w * 0.55))),
      moving('sun bead', UNIT_SPHERE, { name: 'sun bead', baseColor: [0.9, 0.6, 0.25], metallic: 0, roughness: 0.4, emission: [q.glow, q.glow * 0.56, q.glow * 0.2] }, 1, (time) => {
        const [x, , z] = sunDirection((time * DAY) / context.duration), l = Math.hypot(x, z), k = 1 - 0.35 * night(wrapDay((time * DAY) / context.duration));
        return xform().translate((x / l) * R, q.height + t - 0.4 + q.bead * 0.8, (z / l) * R).scale(q.bead * k);
      }),
    ];
    if (q.carriers > 0) instances.splice(3, 0, fixed('carriers', arm, dark, Array.from({ length: q.carriers }, (_, i) => xform().rotateY(((i + 0.25) / q.carriers) * Math.PI * 2))));
    const bead = (time: number): Vec3 => { const [x, , z] = sunDirection((time * DAY) / context.duration), l = Math.hypot(x, z); return [(x / l) * R, q.height + t, (z / l) * R]; };
    return { outputs: { scene: { kind: 'scene', lights: [], instances }, events: hourMoments(bead, context.duration) } };
  },
});
