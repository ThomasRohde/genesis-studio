import { createRandom, defineGenerator, p, smoothstep, xform, type InstanceSet, type Material, type MeshData, type Random, type Vec3, type Xform } from '@genesis/sdk';
import { lathe, MeshBuilder, mergeMeshes, tube } from '@genesis/geometry';
import { fixed } from '../instances.ts';
import { fbm } from './noise.ts';
import { NEVER, type Land } from './land.ts';

/** A lump of leaves: a sphere pushed in and out, with normals that keep its large shape. */
function crown(r: Random, centre: Vec3, size: Vec3, rows: number, columns: number, rough: number): MeshData {
  const b = new MeshBuilder(), bump = (): number => 1 + rough * (r.next() * 2 - 1), ids: number[][] = [];
  const put = (th: number, ph: number, k: number): number => {
    const n: Vec3 = [Math.sin(th) * Math.cos(ph), Math.cos(th), -Math.sin(th) * Math.sin(ph)], m: Vec3 = [n[0] / size[0], n[1] / size[1], n[2] / size[2]], l = Math.hypot(...m);
    return b.vertex([centre[0] + n[0] * size[0] * k, centre[1] + n[1] * size[1] * k, centre[2] + n[2] * size[2] * k], [m[0] / l, m[1] / l, m[2] / l]);
  };
  const north = put(0, 0, bump()), south = put(Math.PI, 0, bump());
  for (let j = 1; j < rows; j++) ids.push(Array.from({ length: columns }, (_, i) => put((j / rows) * Math.PI, ((i + (j % 2) / 2) / columns) * Math.PI * 2, bump())));
  for (let i = 0; i < columns; i++) {
    const n = (i + 1) % columns;
    b.triangle(north, ids[0][i], ids[0][n]); b.triangle(south, ids[rows - 2][n], ids[rows - 2][i]);
    for (let j = 0; j < rows - 2; j++) b.quad(ids[j][i], ids[j + 1][i], ids[j + 1][n], ids[j][n]);
  }
  return b.build();
}
const trunk = (h: number, r: number, bend = 0): MeshData => tube([[0, -0.12, 0], [bend * 0.3, h * 0.5, 0], [bend, h, 0]], (u) => r * (1 - 0.55 * u), 5);

/** Trees of height 1. The trunk stands a little below the ground. */
function conifer(r: Random): MeshData {
  const tiers = 5, parts: MeshData[] = [trunk(0.35, 0.03)];
  for (let i = 0; i < tiers; i++) { const u = i / tiers, w = 0.235 * (1 - u) ** 0.85 * r.range(0.88, 1.12) + 0.02, y = 0.16 + u * 0.68, h = 0.3 * (1 - 0.35 * u); parts.push(lathe([[0, y + 0.035], [w, y], [w * 0.42, y + h * 0.5], [0, y + h]], 8, 0.9)); }
  return mergeMeshes(...parts);
}
function broadleaf(r: Random): MeshData {
  const parts = [trunk(0.5, 0.045, r.range(-0.05, 0.05)), crown(r, [0, 0.64, 0], [0.34, 0.31, 0.34], 6, 9, 0.16)];
  for (let i = 0; i < 3; i++) { const a = r.range(0, 6.28); parts.push(crown(r, [Math.cos(a) * 0.2, r.range(0.48, 0.72), Math.sin(a) * 0.2], [0.22, 0.19, 0.22], 5, 7, 0.18)); }
  return mergeMeshes(...parts);
}
function palm(r: Random): MeshData {
  const lean = r.range(0.08, 0.22), parts = [trunk(0.86, 0.032, lean)], leaves = 9;
  for (let i = 0; i < leaves; i++) {
    const a = (i / leaves) * Math.PI * 2 + r.range(-0.2, 0.2), l = r.range(0.34, 0.44), c = Math.cos(a), s = Math.sin(a), up = r.range(0.05, 0.14);
    const path = Array.from({ length: 5 }, (_, k): Vec3 => { const u = k / 4; return [lean + c * l * u, 0.86 + up * Math.sin(u * 2.2) - 0.24 * u * u, s * l * u]; });
    parts.push(tube(path, (u) => 0.012 + 0.036 * Math.sin(Math.PI * Math.min(1, u * 0.9 + 0.08)), 3));
  }
  return mergeMeshes(...parts);
}

/** Bark below, leaves above, and every tree in its own green. a = [height where leaves begin, share of dry trees, 0, 0], b = second colour. */
const LEAVES = { id: 'world_leaves', wgsl: /* wgsl */ `
fn world_leaves(s: ptr<function, Surface>, a: vec4f, b: vec4f) {
  let k = fract((*s).seed * 7.31); let green = mix((*s).base, b.xyz, k) * (0.72 + 0.56 * fract((*s).seed * 23.7));
  let bark = vec3f(0.13, 0.09, 0.06); let up = smoothstep(a.x - 0.02, a.x + 0.02, (*s).p.y + 2.0 * step(0.07, length((*s).p.xz)));
  (*s).base = mix(bark, green * (0.62 + 0.5 * clamp((*s).p.y, 0.0, 1.0)), up);
}` };

export const forest = defineGenerator({
  id: 'world.forest', version: '1.0.0', category: 'world',
  title: 'Forest that follows the land', summary: 'Plants conifers on cool slopes, broadleaf trees where rivers keep the soil damp and palms along beaches. Lava, cliffs and the crater stay bare.',
  tags: ['vegetation', 'scatter', 'trees'], temporal: 'static', cost: { cookMs: 900, triangles: 3000, instances: 30000 },
  params: {
    trees: p.int(34000, { min: 0, max: 80000, group: 'Forest', description: 'Trees at most. Places that are too steep, dry or young stay empty.' }),
    size: p.float(1.25, { min: 0.3, max: 5, group: 'Forest', description: 'Typical height of a tree in units of the world.' }),
    treeLine: p.float(0.62, { min: 0.1, max: 1, group: 'Forest', description: 'Height above which nothing grows, as a fraction of the peak.' }),
    cool: p.color([0.03, 0.062, 0.02], { group: 'Look' }), lush: p.color([0.06, 0.118, 0.018], { group: 'Look' }), palm: p.color([0.085, 0.135, 0.03], { group: 'Look' }),
  },
  inputs: { land: { type: 'land', required: true } }, outputs: { scene: { type: 'scene' } },
  cook({ params: q, inputs, context }) {
    const l = inputs.land as Land, r = context.random.stream('places'), o = l.options, R = o.radius, patch = fbm(context.random.stream('patch').seed, 4);
    const kinds: { name: string; meshes: MeshData[]; colour: Vec3; second: Vec3; from: number; places: Xform[][] }[] = [
      { name: 'conifer', meshes: [], colour: q.cool, second: [q.cool[0] * 1.5, q.cool[1] * 1.25, q.cool[2] * 0.9], from: 0.15, places: [] },
      { name: 'broadleaf', meshes: [], colour: q.lush, second: [q.lush[0] * 1.9, q.lush[1] * 1.15, q.lush[2]], from: 0.3, places: [] },
      { name: 'palm', meshes: [], colour: q.palm, second: [q.palm[0] * 1.3, q.palm[1] * 1.05, q.palm[2]], from: 0.8, places: [] },
    ];
    [conifer, broadleaf, palm].forEach((make, k) => { for (let i = 0; i < 3; i++) { kinds[k].meshes.push(make(createRandom(`${kinds[k].name}${i}`))); kinds[k].places.push([]); } });
    const cell = q.size * 0.33, taken = new Set<number>(), size = r.stream('size');
    for (let i = 0; i < q.trees * 24 && taken.size < q.trees; i++) {
      const d = Math.sqrt(r.next()) * Math.min(R - 2, o.coast * 1.5), a = r.next() * Math.PI * 2, x = Math.cos(a) * d, z = Math.sin(a) * d, luck = r.next(), turn = r.next() * 6.283, k3 = r.int(0, 2), h = l.heightAt(x, z);
      if (h < 0.18 || l.fromCut(x, z) < q.size * 0.42) continue;
      const e = 0.35, gx = (l.heightAt(x + e, z) - l.heightAt(x - e, z)) / (2 * e), gz = (l.heightAt(x, z + e) - l.heightAt(x, z - e)) / (2 * e), steep = Math.hypot(gx, gz);
      const river = l.sample(l.river, x, z), n = patch(x / 13, z / 13), top = o.peak * q.treeLine * (1 + 0.25 * n);
      if (steep > 1.5 || river > -0.3 || h > top) continue;
      let hot = false; for (const [u, v] of [[0, 0], [1.7, 0], [-1.7, 0], [0, 1.7], [0, -1.7], [1.2, 1.2], [-1.2, 1.2], [1.2, -1.2], [-1.2, -1.2]]) if (l.sample(l.lava, x + u, z + v) > 0 && l.sample(l.lava, x + u, z + v) < NEVER) hot = true;
      if (hot) continue;
      const coast = l.sample(l.coast, x, z), beach = h < 1.1 && coast < 5;
      const damp = 0.45 + 0.9 * n + 0.45 * smoothstep(-1, -0.35, river), chance = beach ? 0.16 : smoothstep(-0.05, 0.6, damp) * smoothstep(1.5, 0.95, steep) * smoothstep(top, top * 0.72, h);
      if (luck > chance) continue;
      const key = Math.floor((x + R) / cell) * 4096 + Math.floor((z + R) / cell); if (taken.has(key)) continue; taken.add(key);
      const kind = beach ? 2 : h > o.peak * 0.2 + 5 * n || steep > 0.75 ? 0 : 1, s = q.size * [1.12, 0.86, 1][kind] * Math.exp(size.gaussian(0, 0.2)) * (kind === 0 ? 1 - 0.45 * smoothstep(top * 0.6, top, h) : 1);
      kinds[kind].places[k3].push(xform().translate(x, h, z).rotateY(turn).scale(s * size.range(0.88, 1.15), s, s * size.range(0.88, 1.15)));
    }
    const instances: InstanceSet[] = kinds.flatMap((k) => {
      const material: Material = { name: k.name, baseColor: k.colour, metallic: 0, roughness: 0.85, ior: 1.35, finish: { program: LEAVES, a: [k.from, 0, 0, 0], b: [...k.second, 0] } };
      return k.meshes.map((m, i) => ({ m, places: k.places[i], i })).filter((x) => x.places.length > 0).map((x) => fixed(`${k.name} ${x.i + 1}`, x.m, material, x.places));
    });
    return { outputs: { scene: { kind: 'scene', lights: [], instances } } };
  },
});
