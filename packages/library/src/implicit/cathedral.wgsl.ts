/**
 * Gothic Menger lattice. A solid is pierced by crossing ogive halls, and what remains between the halls is pierced by
 * the same halls at a third of the size, without end. Two halls that cross make a groin vault by themselves.
 *
 * The lattice is invariant under one similarity S: a quarter turn about the vertical through FOCUS and a scale of 1/3.
 * Everything that would limit the depth (coarsest hall, finest hall) depends only on the distance to FOCUS, so the
 * invariance is exact and not only as deep as the loop count. A camera that travels from a pose to its image under S
 * arrives where it started.
 *
 * Object space has its origin at FOCUS. One unit is the pitch of level 0. Level k has pitch 3^-k.
 */
export const FOCUS = [0.4, 0, 0.2] as const;
/** Pitch of the coarsest hall that can come close to a point at distance r from FOCUS is COARSE × r. */
export const COARSE = 55;
/** Height above the floor, in pitches, where the painted web of a vault begins. */
export const VAULT = 0.522;
const LOG3 = 1.5849625007;

/** `id` prefixes every helper, so that several programs can carry their own copy. */
export const cathedralCore = (id: string): string => /* wgsl */ `
// Ogive in units of the pitch. Negative inside. h = [half width, spring height, arc offset, arc radius]
fn ${id}_ogive(u: f32, y: f32, h: vec4f) -> f32 { return select(u - h.x, length(vec2f(u + h.z, y - h.y)) - h.w, y > h.y); }
fn ${id}_profile(a: vec4f) -> vec4f { let rise = a.z - a.y; let c = (rise * rise - a.x * a.x) / (2.0 * a.x); return vec4f(a.x, a.y, c, a.x + c); }
// Centre of the hall lattice at level k. FOCUS is a fixed point of the recursion.
fn ${id}_lattice(p: vec3f, k: i32, pitch: f32) -> vec3f {
  var o = vec2f(0.0);
  for (var i = k; i < 0; i++) { o = vec2f(1.0 - 3.0 * o.y, 3.0 * o.x - 1.0); }
  return vec3f(p.x + ${FOCUS[0]} - o.x, p.y, p.z + ${FOCUS[2]} - o.y) / pitch;
}
// Undoes S k times, with the lattice's own shift. A window or a stone and its image under S get the same coordinates.
fn ${id}_home(l: vec3f, k: i32) -> vec3f {
  var q = l;
  for (var i = k; i > 0; i--) { let c = pow(3.0, f32(i - 1)); q = vec3f(round(c) - q.z, q.y, q.x - round(c)); }
  for (var i = k; i < 0; i++) { q = vec3f(q.z, q.y, -q.x); }
  return q;
}
fn ${id}_unwind(p: vec3f, k: i32) -> vec3f {            // S^-k about FOCUS
  let q = p * pow(3.0, f32(k)); let turn = ((k % 4) + 4) % 4;
  if (turn == 1) { return vec3f(-q.z, q.y, q.x); } if (turn == 2) { return vec3f(-q.x, q.y, -q.z); } if (turn == 3) { return vec3f(q.z, q.y, -q.x); }
  return q;
}
fn ${id}_lod(p: vec3f) -> f32 { return -log2(max(length(p), 1e-5)) / ${LOG3}; }   // rises by one with every application of S
// Bars of a two-light window with an eye in its head. Distance in the plane of the window.
fn ${id}_tracery(u: f32, y: f32, h: vec4f) -> f32 {
  let half_h = vec4f(h.x * 0.5, h.y * 0.92, h.z * 0.5, h.w * 0.5);
  let light = abs(${id}_ogive(abs(u - h.x * 0.5), y, half_h));
  let eye = abs(length(vec2f(u, y - h.y - 0.155)) - 0.052);
  let e = abs(vec2f(u, y - h.y - 0.155));                       // quatrefoil: four lobes meet in cusps
  let foil = abs(length(vec2f(max(e.x, e.y) - 0.021, min(e.x, e.y))) - 0.0195);
  return min(min(select(u, light, y > h.y * 0.92 || u < 0.01), eye), foil + 0.0035);
}
struct ${id}_Field { stone: f32, trim: f32, glass: f32, wall: f32, rest: f32 }   // rest = lower bound for levels that were not visited
// a = [half width, spring height, apex height, lantern radius], b = [levels of detail, rib radius, depth of the glass, _]
fn ${id}_field(p: vec3f, a: vec4f, b: vec4f) -> ${id}_Field {
  let lod = ${id}_lod(p); let h = ${id}_profile(a);
  let first = i32(ceil(lod - ${(Math.log(COARSE) / Math.log(3)).toFixed(4)}));
  let finest = lod + b.x;
  var out = ${id}_Field(-1e9, 1e9, 1e9, -1e9, 1e9);
  var pitch = pow(3.0, -f32(first)); var web = 1e9; var shield = 1e9; var plumb = -1e9; var pier = 1e9;
  for (var k = first; f32(k) < finest; k++) {
    // Finer halls only remove stone, so a comfortable distance is already a lower bound.
    if (out.stone > 0.3 * pitch) { out.stone -= 0.04 * pitch; out.rest = out.stone; break; }
    let l = ${id}_lattice(p, k, pitch);
    let q = vec3f(abs(l.x - round(l.x)), l.y - floor(l.y), abs(l.z - round(l.z)));
    let shrink = (1.0 - clamp(finest - f32(k), 0.0, 1.0)) * a.x;   // the last level opens gradually
    let ax = ${id}_ogive(q.z, q.y, h) + shrink; let az = ${id}_ogive(q.x, q.y, h) + shrink;
    let rr = length(q.xz);
    let yl = 0.9 - a.w;
    let lantern = select(max(rr - a.w, a.y - q.y), length(vec2f(rr, q.y - yl)) - a.w, q.y > yl) + shrink;
    let side = min(ax, az);
    let hall = max(side, -q.y);
    let coarse = out.wall / pitch;                                 // distance to what the coarser halls left, walls only

    let grow = 1.0 - shrink / a.x;
    let ring = vec2f(rr - a.w, q.y - (h.y + sqrt(h.w * h.w - (a.w * 0.7071 + h.z) * (a.w * 0.7071 + h.z))));
    let px = abs(q.x - 0.5 + b.z); let pz = abs(q.z - 0.5 + b.z);
    let o1 = max(side - 0.034 * grow, -coarse - 0.012); let o2 = max(side - 0.017 * grow, -coarse - 0.03);
    // All ornament lies close to an arch, to a pane or to the rose, and never far out in a coarser hall. Elsewhere this bound will do.
    var t = max(min(min(abs(ax), abs(az)) - 0.05, min(min(px, pz) - 0.012, max(abs(ring.y), ring.x) - 0.02)), coarse - 0.02);
    if (t < 0.02) {
    // Shafts and ribs hug the profile of the hall. They stand between the arcades of the next level.
    let rib = b.y * (1.0 + 0.7 * exp(-pow((q.y - h.y) / 0.014, 2.0)) + 0.9 * exp(-q.y / 0.012)) * grow;
    let mz = abs(q.z - a.x - round((q.z - a.x) * 3.0) / 3.0); let mx = abs(q.x - a.x - round((q.x - a.x) * 3.0) / 3.0);
    let nz = abs(mz - 1.9 * b.y); let nx = abs(mx - 1.9 * b.y);
    t = min(length(vec2f(az + rib * 0.6, mz)) - rib, length(vec2f(az + rib * 0.3, nz)) - rib * 0.6);
    t = min(t, min(length(vec2f(ax + rib * 0.6, mx)) - rib, length(vec2f(ax + rib * 0.3, nx)) - rib * 0.6));
    // Groin ribs where two halls cross, held by a ring under the lantern.
    let g = ${id}_ogive((q.x + q.z) * 0.5, q.y, h) + shrink; let n = abs(q.x - q.z) * 0.7071;
    t = min(t, length(vec2f(g + rib * 0.5, n)) - rib * 0.9);
    t = min(t, length(ring) - rib * 1.15);
    // A pierced rose closes the lantern. Its light falls to the floor in separate beams.
    let m = vec2f(max(q.x, q.z), min(q.x, q.z));
    let holes = min(min(rr - 0.019, length(m - vec2f(0.0499, 0.0207)) - 0.0165), min(length(m - vec2f(0.077, 0.0)), length(m - vec2f(0.0545, 0.0545))) - 0.0075);
    t = min(t, max(max(abs(ring.y - 0.012) - 0.004, rr - a.w - 0.004), -holes) + shrink);
    // Only the eye is open. The petals hold glass.
    out.glass = min(out.glass, max(max(max(abs(ring.y - 0.012) - 0.003, rr - a.w - 0.004), 0.021 - rr) + shrink, coarse - b.y * 1.5) * pitch);
    // String course at the springing, where a wall stands behind it.
    let sill = q.y - h.y;
    t = min(t, min(max(length(vec2f(q.x - h.x, sill)) - b.y * 0.8, -ax - b.y), max(length(vec2f(q.z - h.x, sill)) - b.y * 0.8, -az - b.y)));
    // Trim exists only where the coarser halls left stone to carry it.
    t = max(t, coarse - b.y * 1.5);

    // The mouth of a hall in a coarser wall is a portal: two receding orders, each edged with a roll.
    let roll = 0.0085 * grow;
    if (k > first) {
      t = min(t, length(vec2f(side - 0.034 * grow, coarse)) - roll);
      t = min(t, length(vec2f(side - 0.017 * grow, coarse + 0.012)) - roll);
      t = min(t, length(vec2f(side, coarse + 0.03)) - roll);
    }

    // Upper storeys are glazed just behind their mouths. Halls on the ground stay open under a tympanum of bare tracery.
    let storey = floor(l.y); let glazed = storey - 3.0 * floor(storey / 3.0) > 0.5;
    let bed = max(max(coarse, plumb / pitch) + b.z * 0.8, -pier / pitch);              // tracery needs an upright wall, not a leaning vault
    let bar = select(0.0075, 0.0065, glazed) * grow; let foot = select(h.y - q.y, -1.0, glazed);
    let tx = max(${id}_tracery(q.z, q.y, h), foot); let tz = max(${id}_tracery(q.x, q.y, h), foot);
    t = min(t, max(min(max(length(vec2f(tx, px)) - bar, ax), max(length(vec2f(tz, pz)) - bar, az)), bed));
    if (glazed) { out.glass = min(out.glass, min(max(max(ax, px - 0.004), bed), max(max(az, pz - 0.004), bed)) * pitch); }
    else { t = min(t, max(min(max(length(vec2f(sill, px)) - bar * 1.5, ax), max(length(vec2f(sill, pz)) - bar * 1.5, az)), bed)); }
    }
    t = max(t, max(0.02 - shield / pitch, -pier / pitch));           // nothing finer grows through a closed web or a pier
    out.trim = min(out.trim, max(t, -q.y) * pitch * 0.9);

    // Under a floor the hall above is near. Without it the distance would jump there, and normals would sample the jump.
    let under = max(1.0 - q.y, min(q.x, q.z) - a.x);
    let carved = min(-min(min(hall, min(lantern, under)), max(min(o1, o2), -q.y)) * pitch, pier);
    out.stone = max(out.stone, carved);
    // A closed web carries each vault. Only the next level may break through it, so no splinters hang from the crown.
    shield = min(shield, max(web, carved)); out.trim = min(out.trim, shield * 0.9);
    web = max(max(max(-side, side - 0.03), ${VAULT} - q.y), max(-lantern, coarse)) * pitch;
    out.wall = max(out.wall, -min(side, lantern) * pitch); plumb = max(plumb, (a.x - min(q.x, q.z)) * pitch);
    // Corners and the orders of a portal stay solid, so no small hall is cut by shafts or mouldings.
    pier = min(pier, min(length(q.xz - a.x) - 0.031, max(side - 0.030, -coarse - 0.030)) * pitch);
    pitch /= 3.0;
  }
  return out;
}`;

export const CATHEDRAL_STONE = {
  id: 'imp_cathedral',
  wgsl: /* wgsl */ `${cathedralCore('imp_cathedral')}
fn imp_cathedral(p: vec3f, a: vec4f, b: vec4f) -> f32 { let f = imp_cathedral_field(p, a, b); return min(min(f.stone, f.trim), min(f.glass, f.rest)); }`,
};
/**
 * Everything a visitor sees, in one finish: dressed limestone, painted vaults, an inlaid polished floor, and stained
 * glass that shines by itself. a = profile of the halls, b = [levels of detail, rib radius, depth of the glass, radiance].
 * Every window draws its own ground, border, medallions and quarries from the hash of its place in the lattice.
 */
export const CATHEDRAL_FINISH = {
  id: 'fin_cathedral',
  wgsl: /* wgsl */ `${cathedralCore('fin_cathedral')}
fn fin_cathedral_glass_hash(i: vec3f) -> vec3f {
  var v = vec3u(vec3i(i) + 32768) * vec3u(1664525u) + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> vec3u(16u); v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return vec3f(v >> vec3u(8u)) / 16777216.0;
}
fn fin_cathedral_glass_tint(h: f32) -> vec3f {                 // cobalt, ruby, gold, sea green, violet
  if (h < 0.58) { return vec3f(0.018, 0.085, 1.0); } if (h < 0.76) { return vec3f(1.0, 0.03, 0.02); }
  if (h < 0.92) { return vec3f(1.0, 0.42, 0.04); } if (h < 0.96) { return vec3f(0.02, 0.5, 0.25); }
  return vec3f(0.3, 0.06, 0.8);
}
fn fin_cathedral_glass(s: ptr<function, Surface>, a: vec4f, b: vec4f) {
  let p = (*s).p; let lod = fin_cathedral_lod(p); let h = fin_cathedral_profile(a);
  var best = 1e9; var uv = vec2f(0.0); var cell = vec3f(0.0); var level = 0; var px = 1.0;
  let first = i32(ceil(lod - 3.7)); var pitch = pow(3.0, -f32(first));
  for (var k = first; f32(k) < lod + b.x; k++) {
    let l = fin_cathedral_home(fin_cathedral_lattice(p, k, pitch), k); let i = round(l); let q = abs(l - i); let y = l.y - floor(l.y);
    if (length(q.xz) < a.w + 0.004 && y > a.y && y < 0.9 && abs((*s).n.y) > 0.9) {       // the rose under a lantern
      let v = l.xz - i.xz; let petal = floor(atan2(v.y, v.x) / 6.2831853 * 8.0 + 8.0); let odd = petal - 2.0 * floor(petal * 0.5);
      let mid = (petal - 7.5) * 0.7853982; let axis = vec2f(cos(mid), sin(mid)); let e = v - axis * 0.0540;
      let g = vec2f(dot(e, axis), dot(e, vec2f(-axis.y, axis.x))); let r = length(g) / 0.0165; let w = clamp((*s).footprint / pitch / 0.0165, 0.01, 0.5);
      if (r < 1.1) {                                                 // a petal: a boss, six panes around it, and a beaded border
        let turn = atan2(g.y, g.x) / 6.2831853; let pane = floor(turn * 6.0 + 6.0); let bead = floor(turn * 18.0 + 18.0);
        let ground = mix(vec3f(0.02, 0.09, 1.0), vec3f(1.0, 0.04, 0.02), odd); let counter = mix(vec3f(1.0, 0.05, 0.03), vec3f(0.03, 0.1, 1.0), odd);
        let shade = fin_cathedral_glass_hash(vec3f(pane, petal, 5.0)).x;
        var c = ground * (0.45 + 0.9 * shade);
        if (r < 0.30) { c = vec3f(1.0, 0.5, 0.09) * 0.8; } else if (r > 0.76) { c = mix(counter * 0.7, vec3f(1.0, 0.5, 0.09) * 0.7, bead - 2.0 * floor(bead * 0.5)); }
        let spoke = (0.5 - abs(fract(turn * 6.0) - 0.5)) * 6.2831853 / 6.0 * r; let stud = (0.5 - abs(fract(turn * 18.0) - 0.5)) * 6.2831853 / 18.0 * r;
        let came = min(min(abs(r - 0.30), abs(r - 0.76)), select(select(1.0, spoke, r > 0.30), stud, r > 0.76));
        (*s).emission = c * mix(0.75, smoothstep(0.03 - w * 0.5, 0.06 + w * 0.5, came), smoothstep(0.4, 0.1, w)) * b.w * 1.1;
      } else { (*s).emission = vec3f(1.0, 0.45, 0.06) * b.w; }
      (*s).base = vec3f(0.02); (*s).roughness = 0.25; return;
    }
    let storey = floor(l.y);
    if (storey - 3.0 * floor(storey / 3.0) > 0.5) {
      let dx = max(abs(q.x - 0.5 + b.z), max(q.z - a.x, 0.0)) * pitch; let dz = max(abs(q.z - 0.5 + b.z), max(q.x - a.x, 0.0)) * pitch;
      if (dx < best && fin_cathedral_ogive(q.z, y, h) < 0.01) { best = dx; uv = vec2f(l.z - i.z, y); cell = vec3f(i.x * 2.0 + sign(l.x - i.x), storey, i.z * 2.0); level = k; px = pitch; }
      if (dz < best && fin_cathedral_ogive(q.x, y, h) < 0.01) { best = dz; uv = vec2f(l.x - i.x, y); cell = vec3f(i.x * 2.0, storey, i.z * 2.0 + sign(l.z - i.z)); level = k; px = pitch; }
    }
    if (best < 0.006 * pitch) { break; }                             // the largest window that has a pane here owns it
    pitch /= 3.0;
  }
  let w = clamp((*s).footprint / px, 1e-4, 0.05);       // one pixel in window units
  let r = fin_cathedral_glass_hash(vec3f(cell.x, cell.y, cell.z));
  let side = select(-1.0, 1.0, uv.x > 0.0);
  let u = abs(uv.x) - h.x * 0.5;                          // each light on its own axis
  // Medallions up the light, quarries between them, a beaded border.
  let rowh = 0.085; let row = floor(uv.y / rowh); let v = (fract(uv.y / rowh) - 0.5) * rowh;
  let m = length(vec2f(u, v)) - 0.030;
  let g = vec2f(u + v * 1.0, u - v * 1.0) / 0.024; let gi = floor(g); let gf = abs(fract(g) - 0.5);
  let edge = -fin_cathedral_ogive(abs(uv.x), uv.y, h);
  let border = edge - 0.016;
  let sector = floor((atan2(v, u) / 6.2831853 + 0.5) * 6.0);
  let rq = fin_cathedral_glass_hash(vec3f(gi + cell.xz * 7.0, row + side * 31.0)); let rm = fin_cathedral_glass_hash(vec3f(row, sector * side, r.x * 97.0));
  let ground = fin_cathedral_glass_tint(r.x);
  var c = mix(ground, fin_cathedral_glass_tint(rq.x), step(0.72, rq.y)) * (0.45 + 0.8 * rq.z);
  if (m < 0.0) { c = fin_cathedral_glass_tint(fract(r.y + 0.42 * f32(length(vec2f(u, v)) < 0.013) + 0.08 * rm.x + 0.3)) * (0.8 + 0.7 * rm.y); }
  if (border < 0.0) { c = mix(vec3f(1.0, 0.5, 0.09), vec3f(0.9, 0.04, 0.03), step(0.5, fract(uv.y * 26.0))) * 0.9; }
  let came = min(min(abs(m), abs(border)), select(1.0, (0.5 - max(gf.x, gf.y)) * 0.017, m > 0.0 && border > 0.0));
  let lead = smoothstep(0.0009 - w * 0.5, 0.0021 + w * 0.5, came);
  let fill = mix(0.72, lead, smoothstep(0.012, 0.003, w));       // far away the lines average out
  let small = smoothstep(0.6, 2.0, f32(level) - lod);      // the small windows are rooms with a candle, and many are dark
  c = mix(c, vec3f(1.0, 0.36, 0.07) * (0.5 + 0.5 * dot(c, vec3f(0.5))), small * step(0.15, r.x));
  let glow = mix(select(1.0, 0.05, r.z < 0.25), select(0.6, 0.02, r.z < 0.82), small) * (0.75 + 0.5 * r.y);
  (*s).emission = c * fill * glow * b.w;
  (*s).base = vec3f(0.02); (*s).roughness = 0.25;
}
fn fin_cathedral_h2(i: vec2f) -> vec2f {                 // pcg2d
  var v = vec2u(vec2i(i) + 32768) * 1664525u + 1013904223u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u; v ^= v >> vec2u(16u); v.x += v.y * 1664525u; v.y += v.x * 1664525u; v ^= v >> vec2u(16u);
  return vec2f(v >> vec2u(8u)) / 16777216.0;
}
fn fin_cathedral_h(i: vec2f) -> f32 { return fin_cathedral_h2(i).x; }
fn fin_cathedral_n(p: vec2f) -> f32 {
  let i = floor(p); let f = fract(p); let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(fin_cathedral_h(i), fin_cathedral_h(i + vec2f(1.0, 0.0)), u.x), mix(fin_cathedral_h(i + vec2f(0.0, 1.0)), fin_cathedral_h(i + 1.0), u.x), u.y);
}
fn fin_cathedral_stone(s: ptr<function, Surface>, a: vec4f, b: vec4f) {
  let p = (*s).p; let n = (*s).n; let lod = fin_cathedral_lod(p);
  let base = floor(lod); let f = lod - base;
  if (n.y > 0.97 && abs(fract(p.y * pow(3.0, base + 3.0) + 0.5) - 0.5) < 0.2) {
    // Floor: the plan of the halls themselves, drawn as nested squares. Black marble, ivory and brass-coloured stone.
    var c = vec3f(0.016, 0.018, 0.022); var line = 0.0; var pitch = pow(3.0, 1.0 - base);
    for (var k = -1; k < 4; k++) {
      let age = f32(k) - f; let on = smoothstep(3.0, 2.0, age) * smoothstep(-2.2, -1.2, age);
      let l = fin_cathedral_lattice(p, i32(base) + k, pitch); let q = abs(l.xz - round(l.xz));
      let w = clamp((*s).footprint / pitch, 1e-4, 0.3);
      let e = abs(max(q.x, q.y) - a.x); let d = abs(q.x + q.y - a.x * 1.0); 
      let inside = max(q.x, q.y) < a.x;
      let t = 0.007; let cover = min(1.0, t * 2.0 / w);
      line = max(line, on * cover * (1.0 - smoothstep(t - w * 0.5, t + w * 0.5, e)));
      if (inside) { c = mix(c, mix(c, vec3f(0.33, 0.27, 0.19), 0.55), on * (1.0 - smoothstep(-w, w, q.x + q.y - a.x)) * 0.9); }
      pitch /= 3.0;
    }
    c = mix(c, vec3f(0.5, 0.33, 0.12), line * 0.8);
    // Slabs settle. Each leans by a fraction of a degree, which breaks up what the polish reflects.
    var lean = vec2f(0.0);
    for (var k = 0; k < 2; k++) {
      let q = fin_cathedral_unwind(p, i32(base) + k).xz * 36.0; let w = (*s).footprint * pow(3.0, base + f32(k)) * 36.0;
      let g = 0.5 - abs(fract(q) - 0.5); let on = select(1.0 - f, f, k == 1) * smoothstep(0.7, 0.2, w);
      lean += on * (fin_cathedral_h2(floor(q)) - 0.5) * 0.016;
      c *= 1.0 - 0.5 * on * (1.0 - smoothstep(0.008, 0.02 + w, min(g.x, g.y))) * 0.03 / (0.03 + w);
    }
    let turn = fin_cathedral_unwind(vec3f(lean.x, 0.0, lean.y), -i32(base)); (*s).shade_n = normalize(vec3f(turn.x, 0.0, turn.z) / max(length(turn.xz), 1e-6) * length(lean) + n);
    let q = fin_cathedral_unwind(p, i32(base)).xz * 40.0; let vein = fin_cathedral_n(q) * 0.6 + fin_cathedral_n(q * 2.7) * 0.4;
    (*s).base = c * (0.8 + 0.4 * vein); (*s).roughness = 0.2 * (0.8 + 0.4 * vein);
    return;
  }
  // Vaults are painted: lapis with gilded stars, as in the Sainte-Chapelle.
  let first = i32(ceil(lod - 3.7)); var pitch = pow(3.0, -f32(first)); let h = fin_cathedral_profile(a);
  for (var k = first; k < first + 5 && n.y < -0.12; k++) {
    let l = fin_cathedral_home(fin_cathedral_lattice(p, k, pitch), k); let q = vec3f(abs(l.x - round(l.x)), l.y - floor(l.y), abs(l.z - round(l.z)));
    let ax = fin_cathedral_ogive(q.z, q.y, h); let az = fin_cathedral_ogive(q.x, q.y, h);
    if (q.y > ${VAULT} && abs(min(ax, az)) < 0.0012 && length(q.xz) > a.w + 0.012) {
      let v = select(vec2f(l.x, q.y * 1.15), vec2f(l.z, q.y * 1.15), az < ax) * 34.0;
      let c = floor(v); let r = fin_cathedral_h2(c); let r2 = fin_cathedral_h2(c + 71.0); let g = v - c - 0.5 + (r2 - 0.5) * 0.5;
      let w = clamp((*s).footprint / pitch * 34.0, 0.0, 1.0); let t = atan2(g.y, g.x) + r.x * 6.0;
      let size = select(0.035 + 0.075 * r.y * r.y, 0.17, r.x > 0.93) * step(0.16, r.x);       // many faint stars, few great ones, and gaps
      let up = clamp((q.y - ${VAULT}) / (h.y + 0.334 - ${VAULT}), 0.0, 1.0);
      let star = 1.0 - smoothstep(-0.5 * w, 0.5 * w + 0.01, length(g) - size * (1.0 + 0.55 * cos(select(5.0, 8.0, r.x > 0.93) * t)));
      let age = 0.75 + 0.5 * fin_cathedral_n(v * 0.35);
      // The blue deepens towards the crown, and a gilded cornice with a row of beads closes the painting below.
      (*s).base = mix(mix(vec3f(0.035, 0.085, 0.26), vec3f(0.010, 0.018, 0.075), sqrt(up)) * age, vec3f(0.78, 0.5, 0.14) * (0.55 + 0.45 * r2.x), mix(star, 0.03, smoothstep(0.35, 0.9, w)));
      let foot = q.y - ${VAULT}; let bead = length(vec2f((fract(v.x * 3.0) - 0.5) / 102.0, foot - 0.0095)) - 0.0034;
      if (foot < 0.022) { (*s).base = mix(vec3f(0.62, 0.4, 0.12), vec3f(0.14, 0.012, 0.01), smoothstep(-0.0008, 0.0008, bead) * step(0.004, foot) * step(foot, 0.015)); }
      (*s).roughness = 0.55;
      return;
    }
    pitch /= 3.0;
  }

  // Courses of ashlar. Two neighbouring sizes cross-fade, and each is laid out in its own unwound frame.
  var joint = 0.0; var tone = 0.0; var cloud = -0.5;
  for (var k = 0; k < 2; k++) {
    let q = fin_cathedral_unwind(p, i32(base) + k); let m = fin_cathedral_unwind(n, i32(base) + k);
    let across = select(q.x, q.z, abs(m.x) > abs(m.z)); let on = select(1.0 - f, f, k == 1);
    let v = q.y * 50.0; let row = floor(v); let x = across * 50.0 / 1.7 + 0.5 * (row - 2.0 * floor(row * 0.5)); let col = floor(x);
    let g = vec2f(min(fract(x), 1.0 - fract(x)) * 1.7, min(fract(v), 1.0 - fract(v)));
    let w = (*s).footprint * pow(3.0, base + f32(k)) * 50.0; let near = smoothstep(0.5, 0.12, w);
    joint = max(joint, on * near * (1.0 - smoothstep(0.012, 0.035 + w, min(g.x, g.y))) * 0.05 / (0.05 + w * 0.5));
    tone += on * (fin_cathedral_h(vec2f(col, row)) - 0.5) * near;
    let u = vec2f(across, q.y) * 9.0;
    cloud += on * (0.6 * fin_cathedral_n(u) + 0.4 * fin_cathedral_n(u * 3.0));
  }
  (*s).base *= (1.0 + 0.28 * tone + 0.35 * cloud) * (1.0 - 0.5 * joint);
  (*s).base *= mix(vec3f(1.0), vec3f(1.05, 1.0, 0.9), clamp(tone + 0.5, 0.0, 1.0));
  (*s).roughness = clamp((*s).roughness + 0.12 * cloud, 0.2, 1.0);
}
fn fin_cathedral(s: ptr<function, Surface>, a: vec4f, b: vec4f) {
  let f = fin_cathedral_field((*s).p, a, b);
  if (f.glass < min(f.stone, f.trim)) { fin_cathedral_glass(s, a, b); } else { fin_cathedral_stone(s, a, b); }
}`,
};

/** Dust that thins out with the distance to FOCUS, as the halls grow. a = [density, height falloff, _, _]. */
export const CATHEDRAL_AIR = {
  id: 'med_cathedral',
  wgsl: /* wgsl */ `
fn med_cathedral(p: vec3f, a: vec4f, b: vec4f) -> f32 { let r = max(length(p), 1e-4); return a.x / r * exp(-a.y * max(p.y, 0.0) / r); }`,
};
