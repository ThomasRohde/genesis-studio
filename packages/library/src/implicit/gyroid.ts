import { defineGenerator, p, xform, type SurfaceProgram } from '@genesis/sdk';
import { moving } from '../instances.ts';
import { metals } from '../surface/metals.ts';

const GYROID: SurfaceProgram = {
  id: 'imp_gyroid',
  wgsl: /* wgsl */ `
// a = [radius, cell frequency, wall half-thickness, blend], b = [phase, _, _, _]
fn imp_gyroid(p: vec3f, a: vec4f, b: vec4f) -> f32 {
  let q = p * a.y + vec3f(b.x);
  let g = dot(sin(q), cos(q.yzx)) / (a.y * 1.75);          // 1.75 bounds the gradient
  let wall = abs(g) - a.z;
  let ball = length(p) - a.x;
  let k = max(a.w - abs(wall - ball), 0.0) / a.w;          // rounded intersection
  return max(wall, ball) + k * k * a.w * 0.25;
}`,
};

export const gyroidOrb = defineGenerator({
  id: 'implicit.gyroid-orb', version: '1.0.0', category: 'geometry',
  title: 'Gyroid orb', summary: 'A sphere carved from a triply periodic minimal surface. Marched as an implicit shape, so its detail never turns into polygons.',
  tags: ['sdf', 'minimal surface'], temporal: 'closed-form', cost: { cookMs: 1, instances: 1 },
  params: {
    radius: p.float(30, { min: 1, max: 500, group: 'Form' }),
    cells: p.float(1.3, { min: 0.5, max: 12, group: 'Form', description: 'Cells across the radius.' }),
    wall: p.float(0.022, { min: 0.005, max: 0.2, group: 'Form', description: 'Half thickness relative to the radius.' }),
    x: p.float(0, { min: -2000, max: 2000, group: 'Placement', locked: true }), y: p.float(30, { min: -2000, max: 2000, group: 'Placement', locked: true }), z: p.float(0, { min: -2000, max: 2000, group: 'Placement', locked: true }),
    turns: p.int(1, { min: -8, max: 8, group: 'Motion' }),
  },
  inputs: { material: { type: 'material', optional: true } }, outputs: { scene: { type: 'scene' } },
  cook({ params: q, inputs, context }) {
    const r = q.radius;
    const shape = { kind: 'implicit' as const, program: GYROID, min: [-r, -r, -r] as const, max: [r, r, r] as const, a: [r, (q.cells * Math.PI * 2) / r, q.wall * r, r * 0.03] as const, relaxation: 0.9, maxSteps: 220 };
    return { outputs: { scene: { kind: 'scene', lights: [], instances: [moving('gyroid orb', shape, inputs.material ?? metals.gold, 1, (t) => xform().translate(q.x, q.y, q.z).rotateY((q.turns * Math.PI * 2 * t) / context.duration).rotateX(0.5))] } } };
  },
});
