import type { Vec2 } from '@genesis/sdk';
import { clean, orient, signedArea, type Outline, type Region } from './polygon.ts';

/** How often an outline goes around a point. A stroke that crosses itself still counts as inside where it overlaps. */
function around(o: Outline, x: number, y: number): boolean {
  let turns = 0;
  for (let i = 0, j = o.length - 1; i < o.length; j = i++) if (o[i][1] > y !== o[j][1] > y && x < ((o[j][0] - o[i][0]) * (y - o[i][1])) / (o[j][1] - o[i][1]) + o[i][0]) turns += o[i][1] > y ? 1 : -1;
  return turns !== 0;
}

/**
 * Joins regions that may overlap, touch or share edges. Every edge is cut where it meets another one, and a piece stays
 * when exactly one of its two sides is inside. Corners stay exact. For drawings of up to some thousand edges.
 * `grain` is the distance below which two points are the same.
 */
export function unite(regions: readonly Region[], grain = 1e-3): Region[] {
  const loops = regions.map((r) => [r.outer, ...(r.holes ?? [])].map((o) => clean(o, grain)).filter((o, i) => i === 0 || o.length > 2)).filter((r) => r[0].length > 2);
  const inside = (x: number, y: number): boolean => loops.some(([outer, ...holes]) => around(outer, x, y) && !holes.some((h) => around(h, x, y)));
  const points: Vec2[] = [], cells = new Map<string, number>();
  const point = (x: number, y: number): number => {
    const i = Math.round(x / grain), j = Math.round(y / grain);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const k = cells.get(`${i + a},${j + b}`); if (k !== undefined && Math.hypot(points[k][0] - x, points[k][1] - y) <= grain) return k; }
    cells.set(`${i},${j}`, points.length);
    return points.push([x, y]) - 1;
  };
  const edges = loops.flat().flatMap((o) => o.map((a, i) => ({ a, b: o[(i + 1) % o.length], cuts: [0, 1] })));
  for (let i = 0; i < edges.length; i++) for (let j = i + 1; j < edges.length; j++) {
    const { a, b } = edges[i], { a: c, b: d } = edges[j];
    if (Math.max(a[0], b[0]) < Math.min(c[0], d[0]) - grain || Math.max(c[0], d[0]) < Math.min(a[0], b[0]) - grain || Math.max(a[1], b[1]) < Math.min(c[1], d[1]) - grain || Math.max(c[1], d[1]) < Math.min(a[1], b[1]) - grain) continue;
    const ux = b[0] - a[0], uy = b[1] - a[1], vx = d[0] - c[0], vy = d[1] - c[1], det = ux * vy - uy * vx;
    if (Math.abs(det) > 1e-12) {
      const s = ((c[0] - a[0]) * vy - (c[1] - a[1]) * vx) / det, t = ((c[0] - a[0]) * uy - (c[1] - a[1]) * ux) / det;
      if (s > 0 && s < 1 && t > 0 && t < 1) { edges[i].cuts.push(s); edges[j].cuts.push(t); }
    }
    // Ends that lie on the other edge, which also covers edges on one line.
    const on = (q: Vec2, e: (typeof edges)[number]): void => { const x = e.b[0] - e.a[0], y = e.b[1] - e.a[1], l = x * x + y * y, s = ((q[0] - e.a[0]) * x + (q[1] - e.a[1]) * y) / l; if (s > 0 && s < 1 && Math.hypot(e.a[0] + x * s - q[0], e.a[1] + y * s - q[1]) <= grain) e.cuts.push(s); };
    on(a, edges[j]); on(b, edges[j]); on(c, edges[i]); on(d, edges[i]);
  }
  const next = new Map<number, Set<number>>();
  for (const { a, b, cuts } of edges) {
    const ids = cuts.sort((x, y) => x - y).map((s) => point(a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s));
    for (let i = 1; i < ids.length; i++) {
      if (ids[i] === ids[i - 1]) continue;
      const p = points[ids[i - 1]], q = points[ids[i]], l = Math.hypot(q[0] - p[0], q[1] - p[1]), nx = (-(q[1] - p[1]) / l) * grain * 2, ny = ((q[0] - p[0]) / l) * grain * 2;
      const x = (p[0] + q[0]) / 2, y = (p[1] + q[1]) / 2, left = inside(x + nx, y + ny);
      if (left === inside(x - nx, y - ny)) continue;
      const [from, to] = left ? [ids[i - 1], ids[i]] : [ids[i], ids[i - 1]];
      next.set(from, (next.get(from) ?? new Set()).add(to));
    }
  }
  const found: Outline[] = [];
  for (const start of [...next.keys()]) while (next.get(start)?.size) {
    const loop = [start];
    for (let at = start, came = start; ;) {
      const ways = [...(next.get(at) ?? [])];
      if (!ways.length) break;
      // Where outlines touch in one point, the sharpest turn to the left stays with its own region.
      const turn = (w: number): number => { const [p, q, r] = [points[came], points[at], points[w]], ax = q[0] - p[0], ay = q[1] - p[1], bx = r[0] - q[0], by = r[1] - q[1]; return Math.atan2(ax * by - ay * bx, ax * bx + ay * by); };
      const way = ways.length === 1 ? ways[0] : ways.reduce((m, w) => (turn(w) > turn(m) ? w : m));
      next.get(at)!.delete(way);
      came = at; at = way;
      if (at === start) break;
      loop.push(at);
    }
    const o = loop.map((i) => points[i]);
    // Points on a straight line say nothing, and an edge break could stumble over them.
    const kept = o.filter((q, i) => { const p = o[(i + o.length - 1) % o.length], r = o[(i + 1) % o.length]; return Math.abs((q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0])) > grain * 0.5 * Math.hypot(r[0] - p[0], r[1] - p[1]); });
    if (kept.length > 2 && Math.abs(signedArea(kept)) > grain) found.push(kept);
  }
  const outers = found.filter((o) => signedArea(o) > 0).sort((a, b) => signedArea(a) - signedArea(b)).map((outer) => ({ outer, holes: [] as Outline[] }));
  for (const h of found.filter((o) => signedArea(o) < 0)) {
    // A point just beside the first edge of the hole, on the side of the material.
    const [p, q] = h, l = Math.hypot(q[0] - p[0], q[1] - p[1]), x = (p[0] + q[0]) / 2 - ((q[1] - p[1]) / l) * grain * 2, y = (p[1] + q[1]) / 2 + ((q[0] - p[0]) / l) * grain * 2;
    outers.find((r) => around(r.outer, x, y))?.holes.push(orient(h, false));
  }
  return outers;
}
