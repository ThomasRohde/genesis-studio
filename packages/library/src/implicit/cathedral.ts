import { defineGenerator, p, type AreaLight, type CameraPose, type Material, type Vec3 } from '@genesis/sdk';
import { fixed } from '../instances.ts';
import { xform } from '@genesis/sdk';
import { kelvin } from '../studio/lighting.ts';
import { CATHEDRAL_AIR, CATHEDRAL_FINISH, CATHEDRAL_STONE, FOCUS } from './cathedral.wgsl.ts';
import type { CathedralShape } from './cathedral-field.ts';
import { similarity, similarPath } from './cathedral-path.ts';
import { passages } from './cathedral-moments.ts';


const GLASS_DEPTH = 0.055;

/** Way-points of the glide, in lattice coordinates: through the crossing, then right into the first arcade. */
export const CATHEDRAL_PATH: readonly { readonly u: number; readonly at: Vec3 }[] = [
  { u: 0, at: [0, 0, -0.4] }, { u: 0.2, at: [0, 0, -0.13] }, { u: 0.38, at: [-0.06, 0, 0.055] }, { u: 0.56, at: [-0.1, 0, 0.215] }, { u: 0.75, at: [-0.01, 0, 0.312] }, { u: 0.89, at: [0.1, 0, 0.33] },
];

export const cathedral = defineGenerator({
  id: 'implicit.cathedral', version: '5.0.0', category: 'geometry',
  title: 'Infinite cathedral', summary: 'Gothic halls that pierce a solid at every scale.',
  tags: ['sdf', 'fractal', 'architecture'], temporal: 'static', cost: { cookMs: 1, instances: 1 },
  params: {
    halfWidth: p.float(1 / 6, { min: 0.12, max: 0.2, group: 'Hall' }),
    spring: p.float(0.333, { min: 0.15, max: 0.45, group: 'Hall' }),
    apex: p.float(0.655, { min: 0.4, max: 0.72, group: 'Hall' }),
    lantern: p.float(0.09, { min: 0.04, max: 0.14, group: 'Hall' }),
    detail: p.float(3.6, { min: 1, max: 7, group: 'Detail' }),
    stone: p.color([0.4, 0.375, 0.34], { group: 'Stone' }),
    glow: p.float(2, { min: 0, max: 60, group: 'Glass' }),
    rib: p.float(0.0105, { min: 0.003, max: 0.025, group: 'Detail' }),
  },
  inputs: {}, outputs: { scene: { type: 'scene' } },
  cook({ params: q }) {
    const box = { min: [-12, -0.2, -12] as const, max: [12, 6.5, 12] as const, relaxation: 0.9, maxSteps: 260, detail: 1e-4 };
    const profile = [q.halfWidth, q.spring, q.apex, q.lantern] as const, detail = [q.detail, q.rib, GLASS_DEPTH, 0] as const;
    const stone: Material = { name: 'limestone, paint and glass', baseColor: q.stone, metallic: 0, roughness: 0.8, finish: { program: CATHEDRAL_FINISH, a: profile, b: [q.detail, q.rib, GLASS_DEPTH, q.glow] } };
    const instances = [fixed('halls', { kind: 'implicit', program: CATHEDRAL_STONE, ...box, a: profile, b: detail, quick: [Math.max(1, q.detail - 1.2), q.rib, GLASS_DEPTH, 0] }, stone, [xform()])];
    return { outputs: { scene: { kind: 'scene', lights: [], instances } } };
  },
});

export const shapeOf = (q: { halfWidth: number; spring: number; apex: number; lantern: number; detail: number; rib: number }): CathedralShape => ({ halfWidth: q.halfWidth, spring: q.spring, apex: q.apex, lantern: q.lantern, detail: q.detail, rib: q.rib, glassDepth: GLASS_DEPTH });

export const cathedralLight = defineGenerator({
  id: 'lighting.cathedral', version: '5.0.0', category: 'lighting',
  title: 'Cathedral light', summary: 'Lantern light over the crossings, repeated at every scale.',
  temporal: 'static',
  params: {
    guide: p.float(11000, { min: 0, max: 200000, group: 'Beam' }), guideSpread: p.float(3, { min: 1, max: 60, unit: '°', group: 'Beam' }),
    beam: p.float(2700, { min: 0, max: 200000, group: 'Beam' }), farBeam: p.float(15000, { min: 0, max: 200000, group: 'Beam' }), rake: p.float(1100, { min: 0, max: 200000, group: 'Beam' }), panes: p.float(230, { min: 0, max: 50000, group: 'Beam' }), hearth: p.float(3000, { min: 0, max: 200000, group: 'Beam' }),
    beamK: p.float(3300, { min: 1800, max: 12000, unit: 'K', group: 'Beam' }), beamSpread: p.float(11, { min: 2, max: 60, unit: '°', group: 'Beam' }),
    lantern: p.float(30000, { min: 0, max: 2000000, group: 'Lantern' }), lanternK: p.float(3600, { min: 1800, max: 12000, unit: 'K', group: 'Lantern' }),
    shaft: p.float(1000, { min: 0, max: 100000, group: 'Shaft' }), shaftK: p.float(2700, { min: 1800, max: 12000, unit: 'K', group: 'Shaft' }), shaftSize: p.float(0.05, { min: 0.01, max: 3, group: 'Shaft' }),
    shaftX: p.float(1.3, { min: -5, max: 5, group: 'Shaft' }), shaftY: p.float(1.45, { min: 0, max: 6, group: 'Shaft' }), shaftZ: p.float(-0.25, { min: -5, max: 5, group: 'Shaft' }),
    dusk: p.float(9, { min: 0, max: 100, group: 'Dusk' }), duskColor: p.color([0.3, 0.52, 1], { group: 'Dusk' }),
    air: p.float(0.17, { min: 0, max: 5, group: 'Air' }), forward: p.float(0.3, { min: 0, max: 0.95, group: 'Air' }),
    levelsUp: p.int(2, { min: 0, max: 4 }), levelsDown: p.int(3, { min: 0, max: 5 }),
  },
  inputs: {}, outputs: { scene: { type: 'scene' } },
  cook({ params: q }) {
    const tint = (k: number, i: number): Vec3 => { const c = kelvin(k); return [c[0] * i, c[1] * i, c[2] * i]; };
    const rel = (v: Vec3): Vec3 => [v[0] - FOCUS[0], v[1] - FOCUS[1], v[2] - FOCUS[2]];
    const lights: AreaLight[] = [];
    for (let n = -q.levelsUp; n <= q.levelsDown; n++) {
      const s = 3 ** -n, put = (name: string, shape: 'rect' | 'disc', at: Vec3, to: Vec3, w: number, h: number, radiance: Vec3, visible: boolean, spread = 90): void => {
        lights.push({ name: `${name} ${n}`, shape, position: similarity(rel(at), n), target: similarity(rel(to), n), size: [w * s, h * s], radiance, visible, spread });
      };
      put('lantern', 'disc', [0, 0.87, 0], [0, 0, 0], 0.012, 0.012, tint(q.lanternK, q.lantern), false);
      put('beam', 'disc', [0, 0.604, 0], [0, 0, 0], 0.036, 0.036, tint(q.beamK, q.beam), false, q.beamSpread);
      put('far beam', 'disc', [2, 0.604, 0], [2, 0, 0], 0.036, 0.036, tint(q.beamK, q.farBeam), false, q.beamSpread);   // two bays on, in sight from the long hall
      put('hearth', 'disc', [0.47, 0.42, 0.05], [-0.167, 0.22, -0.33], 0.04, 0.04, tint(2700, q.hearth), false, 12);   // makes the next, smaller doorway glow from within
      put('blue pane', 'rect', [0.156, 0.17, 0.222], [0.01, 0, 0.23], 0.034, 0.05, [0.12 * q.panes, 0.3 * q.panes, q.panes], false, 14);   // the windows beside the doorway colour its floor
      put('gold pane', 'rect', [0.156, 0.17, 0.444], [0.01, 0, 0.43], 0.034, 0.05, [q.panes, 0.32 * q.panes, 0.1 * q.panes], false, 14);
      put('rake', 'disc', [0.22, 0.34, -0.13], [-0.22, 0.12, 0.1667], 0.03, 0.03, tint(q.beamK, q.rake), false, 17);   // gives the pier on the way to the hall a lit and a dark side
      put('guide', 'disc', [-0.6, 1.1, 1.2], [0.12, 0, 0.3], 0.05, 0.05, tint(q.beamK, q.guide), false, q.guideSpread);   // falls on the doorway that the camera takes next
      put('shaft', 'disc', [q.shaftX, q.shaftY, q.shaftZ], [0, 0.05, 0.03], q.shaftSize, q.shaftSize, tint(q.shaftK, q.shaft), false);
      put('dusk', 'disc', [-0.3, 1.6, 3.1], [0, 0.05, 0.1], 1.2, 1.2, [q.duskColor[0] * q.dusk, q.duskColor[1] * q.dusk, q.duskColor[2] * q.dusk], false);
    }
    return { outputs: { scene: { kind: 'scene', instances: [], lights: lights.filter((l) => Math.max(...l.radiance) > 0), ...(q.air > 0 ? { medium: { program: CATHEDRAL_AIR, a: [q.air, 0, 0, 0] as const, albedo: [0.92, 0.94, 1] as const, anisotropy: q.forward, maxDistance: 20 } } : {}), environment: { wgsl: 'fn environment(d: vec3f) -> vec3f { return vec3f(0.01, 0.018, 0.035); }' } } } };
  },
});

export const cathedralCamera = defineGenerator({
  id: 'camera.cathedral-spiral', version: '5.1.0', category: 'camera',
  title: 'Spiral into the cathedral', summary: 'Glides through the crossing, turns into an arcade and finds itself in the hall where it began, three times smaller.',
  temporal: 'closed-form',
  params: {
    height: p.float(0.1, { min: 0.02, max: 0.5, live: true }), focalLength: p.float(20, { min: 10, max: 100, unit: 'mm', live: true }),
    ahead: p.float(0.17, { min: 0.02, max: 1, live: true }), tilt: p.float(0.06, { min: -0.5, max: 0.5, live: true }), rise: p.float(0.2, { min: 0, max: 1, live: true }), offset: p.float(0, { min: -1, max: 1, live: true }),
    seek: p.float(0.43, { min: 0, max: 0.8, live: true }), breath: p.float(-0.12, { min: -0.8, max: 0.8, live: true }),
  },
  inputs: {}, outputs: { camera: { type: 'camera' }, events: { type: 'events', description: 'What the camera passes: openings, ribs, crossings and the doorway into the smaller copy.' } },
  cook({ signals: s, context }) {
    const path = similarPath(CATHEDRAL_PATH);
    const sample = (t: number): CameraPose => {
      const x = (t % context.duration) / context.duration, phase = 4 * Math.PI * 0.3;
      // Evens out the path: a little quicker in front of the doorway, a little slower in the long hall.
      const u = x + (s.breath(t) / (4 * Math.PI)) * (Math.sin(4 * Math.PI * x - phase) + Math.sin(phase)) + s.offset(t);
      // From the long hall on, the view is drawn to the crossing of the smaller copy, which lies beyond the doorway.
      const at = path(u), look = path(u + s.ahead(t) + s.seek(t) * (0.5 - 0.5 * Math.cos(2 * Math.PI * (u - 0.02)))), k = 3 ** -u;
      const glance = s.tilt(t) + s.rise(t) * (0.5 + 0.5 * Math.cos(2 * Math.PI * (u - 0.04))) ** 4;   // up to the rose before each crossing
      return { position: [at[0], s.height(t) * k, at[2]], target: [look[0], (s.height(t) + glance) * k, look[2]], up: [0, 1, 0], focalLength: s.focalLength(t), fStop: Infinity };
    };
    return { outputs: { camera: { kind: 'camera', sample }, events: passages((t) => sample(t).position, context.duration) } };
  },
});
