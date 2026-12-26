# Writing a generator

For agents. `source.guide` gives you this page. A generator is one TypeScript file that turns parameters into shapes, materials, light, cameras or motion. Write one when no generator makes what the person asked for. `generators.list` shows what exists. Plain bodies (box, sphere, cylinder, cone, torus, capsule, tube, prism or star, plane) and solid letters are there as `shape.*`: `generators.list` with the category `shape`.

## The way
1. Look at one that is near to your idea: `source.list` names the file of each generator, `source.read` gives its text.
2. Write `packages/library/src/made/<name>.ts` with `source.write` and `base: null`. The library lists every generator in that folder by itself, so touch no other file for a new one. A file that several of yours share, such as a common plan or clock, goes into the same folder. Say in `why` what it makes, for a person who does not read code.
3. `source.write` checks the types, runs the code in a sandbox and compiles its shaders. If anything is wrong, nothing is written and you get each problem with its line. Correct it and send the whole text again.
4. Put it into the scene with `scene.edit`: `add-node`, then `set-output` with the outputs that are there already and yours. Do both in one call.
5. Render a frame and look. Then change the parameters, or the code: `source.read` gives the hash that `base` needs.

Change a file that exists only when the task is about it, because other scenes use it. If its pictures change, raise the major version.

## A whole one
```ts
import { defineGenerator, p, xform, type Material, type SurfaceProgram } from '@genesis/sdk';
import { moving } from '../instances.ts';

const DROP: SurfaceProgram = {
  id: 'made_drop',
  wgsl: /* wgsl */ `
// a = [radius, height of the ripples, number of ripples, phase]
fn made_drop(q: vec3f, a: vec4f, b: vec4f) -> f32 {
  let d = length(q) - a.x;
  return (d - a.y * sin(atan2(q.z, q.x) * a.z + a.w) * (1.0 - smoothstep(0.0, a.x, abs(q.y)))) * 0.7;
}`,
};
const GLASS: Material = { name: 'sea glass', baseColor: [1, 1, 1], metallic: 0, roughness: 0.02, transmission: 1, ior: 1.45, absorption: [0.02, 0.006, 0.004] };

export const rippledDrop = defineGenerator({
  id: 'made.rippled-drop', version: '1.0.0', category: 'geometry',
  title: 'Rippled drop', summary: 'A drop of glass with ripples around its middle.',
  temporal: 'closed-form', cost: { cookMs: 1, instances: 1 },
  params: {
    radius: p.float(30, { min: 1, max: 500, group: 'Form' }),
    ripples: p.int(9, { min: 3, max: 40, group: 'Form', description: 'Ripples around the middle.' }),
    y: p.float(34, { min: -2000, max: 2000, group: 'Placement', locked: true }),
    turns: p.int(1, { min: -8, max: 8, group: 'Motion', description: 'Turns in one loop.' }),
  },
  inputs: { material: { type: 'material', optional: true } }, outputs: { scene: { type: 'scene' } },
  cook({ params: q, inputs, context }) {
    const r = q.radius, edge = r * 1.1;
    const shape = { kind: 'implicit' as const, program: DROP, min: [-edge, -edge, -edge] as const, max: [edge, edge, edge] as const, a: [r, r * 0.05, q.ripples, 0] as const, relaxation: 0.9, maxSteps: 200 };
    return { outputs: { scene: { kind: 'scene', lights: [], instances: [moving('drop', shape, inputs.material ?? GLASS, 1, (t) => xform().translate(0, q.y, 0).rotateY((q.turns * 2 * Math.PI * t) / context.duration))] } } };
  },
});
```

## Rules
- Export the generator. Its id, and every WGSL id, must exist only once. Helper functions in WGSL start with the id of their program and `_`.
- `cook` runs when a parameter changes. What moves is a pure function of `t` in seconds, asked in any order. Keep no state, and use no clock and no `Math.random`: `context.random` gives named streams.
- In a loop everything is back at its start after `context.duration`, so count whole turns and whole waves.
- Give parameters names, groups and ranges that a person understands. They become sliders. For what cannot be, throw a `GenesisError` with a hint.
- Y is up, and the floor of the studio lights is at y = 0. Colour is linear. Look at `metresPerUnit` and at the size of the things in the open scene before you choose a size.
- Numbers that change belong in `a` and `b` of a finish, a medium, an implicit shape or the surroundings, never in the WGSL text. New text means a new shader, and building one for each picture makes the preview stutter and films slow.
- Every loop in WGSL needs a fixed limit. A shader that takes more than two seconds stops the graphics card for everybody.
- Import only from `@genesis/…` packages and from files of the library. No pictures, models or data from elsewhere. Models that the person brought in are the one exception: `model.list` names them, and the generator `model.imported` shows them.

## Where to read on
| For | Read |
|---|---|
| Shapes: `mesh`, `sphere`, `implicit`, `traced`. Materials, lights, fog, beams | `packages/sdk/src/values.ts` |
| Kinds of parameters | `packages/sdk/src/params.ts` |
| Ports, `cook`, simulations | `packages/sdk/src/generator.ts` |
| Meshes: `lathe`, `tube`, `extrude`, `MeshBuilder`, `mergeMeshes` | `packages/geometry/src/mesh.ts` |
| Many copies of one shape: `fixed` and `moving` | `packages/library/src/instances.ts` |
| Wood, stone, paper, cloth, leaf, wax and more, as functions: `stock.oak()` | `packages/library/src/surface/stock.ts` |
| Many things that are not all alike and not evenly spaced: `individuals`, `crowd`, `unevenWgsl` | `packages/library/src/nature.ts` |
| Metals, and finishes for materials in WGSL | `packages/library/src/surface/` |
| A finish may read and write | `SURFACE_WGSL` in `packages/sdk/src/values.ts` |
| Simulations on the graphics card | `packages/simulation/src/` |

The sandbox has no graphics card, so a simulation is tried only when you use it in a scene. The studio shows `implicit` and `traced` shapes. Only in the picture quality `light`, or on a slow graphics card, a quicker preview can leave them out while the scene plays. `render.frame` always shows them.
