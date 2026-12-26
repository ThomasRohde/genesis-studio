import type { Gpu } from '@genesis/gpu';

/**
 * A painter's hand. The finished picture is painted again with brush strokes, from broad to fine. Each stroke takes one colour from the
 * picture and follows its forms. Fine strokes come only where the picture has detail, so quiet surfaces stay broad and close tones melt
 * into each other. All sizes count in thousandths of the picture width, so a small look and a large picture show the same strokes.
 */
const U = /* wgsl */ `
struct U { size: vec2u, unit: f32, amount: f32, along: vec2i, sigma: f32, reach: f32, width: f32, length: f32, strength: f32, keep: f32, tolerance: f32, layer: u32, grain: f32, seed: f32 }
@group(0) @binding(0) var<uniform> u: U;
fn lum(c: vec3f) -> f32 { return dot(c, vec3f(0.30, 0.55, 0.15)); }
fn inside(q: vec2i) -> vec2i { return clamp(q, vec2i(0), vec2i(u.size) - 1); }
fn grid(c: vec2i, k: u32) -> f32 { var v = (bitcast<u32>(c.x) * 0x8da6b343u) ^ (bitcast<u32>(c.y) * 0xd8163841u) ^ (k * 0xcb1ab31fu); v = (v ^ (v >> 15u)) * 0x2c1b3c6du; v = (v ^ (v >> 12u)) * 0x297a2d39u; v ^= v >> 15u; return f32(v >> 8u) / 16777216.0; }
fn cloud(p: vec2f, k: u32) -> f32 { let c = vec2i(floor(p)); let f = fract(p); let t = f * f * (3.0 - 2.0 * f); return mix(mix(grid(c, k), grid(c + vec2i(1, 0), k), t.x), mix(grid(c + vec2i(0, 1), k), grid(c + vec2i(1, 1), k), t.x), t.y) - 0.5; }
/** Places where the painter lets an edge melt away, about a tenth of the picture. q in thousandths of the width. */
fn lost(q: vec2f) -> f32 { return smoothstep(0.20, 0.34, cloud(q / 62.0 + 11.0, 31u) + 0.5 * cloud(q / 25.0 + 5.0, 32u)); }
/** Only edges between close tones may melt. A strong edge always stays. */
fn quiet(gap: vec3f) -> f32 { return 1.0 - smoothstep(0.05, 0.14, max(abs(gap.r), max(abs(gap.g), abs(gap.b)))); }`;
/** One direction of a Gaussian. Wide ones take every n-th pixel. */
const BLUR = /* wgsl */ `${U}
@group(0) @binding(1) var src: texture_2d<f32>;
@group(0) @binding(2) var dst: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= u.size)) { return; }
  let q = vec2i(g.xy); let step = max(1, i32(u.sigma / 6.0)); let n = i32(ceil(3.0 * u.sigma / f32(step)));
  var sum = textureLoad(src, q, 0); var ws = 1.0;
  for (var i = 1; i <= n; i++) { let x = f32(i * step) / max(u.sigma, 1e-3); let w = exp(-0.5 * x * x); let o = u.along * i * step; sum += (textureLoad(src, inside(q + o), 0) + textureLoad(src, inside(q - o), 0)) * w; ws += 2.0 * w; }
  textureStore(dst, q, sum / ws);
}`;
/** How much happens in each place, kept in the alpha of the picture. */
const DETAIL = /* wgsl */ `${U}
@group(0) @binding(1) var pic: texture_2d<f32>;
@group(0) @binding(2) var soft: texture_2d<f32>;
@group(0) @binding(3) var dst: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= u.size)) { return; }
  let c = textureLoad(pic, g.xy, 0).rgb; textureStore(dst, g.xy, vec4f(c, abs(lum(c) - lum(textureLoad(soft, g.xy, 0).rgb))));
}`;
const JOIN = /* wgsl */ `${U}
@group(0) @binding(1) var pic: texture_2d<f32>;
@group(0) @binding(2) var soft: texture_2d<f32>;
@group(0) @binding(3) var dst: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) { if (all(g.xy < u.size)) { let s = textureLoad(soft, g.xy, 0); let c = textureLoad(pic, g.xy, 0).rgb; textureStore(dst, g.xy, vec4f(mix(c, s.rgb, 0.8 * lost(vec2f(g.xy) / u.unit) * quiet(c - s.rgb)), s.a)); } }`;
/** Which way the forms run: products of the slope of the tone. */
const SLOPE = /* wgsl */ `${U}
@group(0) @binding(1) var src: texture_2d<f32>;
@group(0) @binding(2) var dst: texture_storage_2d<rgba16float, write>;
fn at(q: vec2i) -> f32 { return lum(textureLoad(src, inside(q), 0).rgb); }
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= u.size)) { return; }
  let q = vec2i(g.xy); let a = at(q + vec2i(-1, -1)); let b = at(q + vec2i(1, -1)); let c = at(q + vec2i(-1, 1)); let d = at(q + vec2i(1, 1));
  let s = u.unit * vec2f(b + d - a - c + 2.0 * (at(q + vec2i(1, 0)) - at(q - vec2i(1, 0))), c + d - a - b + 2.0 * (at(q + vec2i(0, 1)) - at(q - vec2i(0, 1))));
  textureStore(dst, q, vec4f(s.x * s.x, s.x * s.y, s.y * s.y, 0.0) * 300.0);
}`;
/** One layer. Its cells are painted class by class, and a pixel has exactly one cell of each class near it, so all pixels agree on which stroke lies on top. */
const STROKES = /* wgsl */ `${U}
@group(0) @binding(1) var pic: texture_2d<f32>;
@group(0) @binding(2) var colour: texture_2d<f32>;
@group(0) @binding(3) var slope: texture_2d<f32>;
@group(0) @binding(4) var under: texture_2d<f32>;
@group(0) @binding(5) var dst: texture_storage_2d<rgba16float, write>;
fn h(c: vec2i, k: u32) -> f32 { return grid(c, k + u.layer * 977u); }
fn hairs(x: f32, c: vec2i) -> f32 { let i = floor(x); let f = x - i; return mix(h(vec2i(i32(i), c.x * 31 + c.y * 17), 7u), h(vec2i(i32(i) + 1, c.x * 31 + c.y * 17), 7u), f * f * (3.0 - 2.0 * f)); }
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= u.size)) { return; }
  let q = vec2i(g.xy); let p = vec2f(g.xy); var c = textureLoad(under, q, 0); let here = textureLoad(colour, q, 0).rgb;
  let w = u.width * u.unit; let l = u.length * u.unit; let s = w * 0.95; let reach = i32(u.reach); let n = 2 * reach + 1; let all_ = n * n;
  // Light is laid on thick, with many short strokes. Shade stays thin and broad.
  let there = p / u.unit; let thick = smoothstep(0.62, 0.86, lum(here)) * smoothstep(-0.16, 0.12, cloud(there / 13.0, 33u)); let gone = lost(there);
  let wanted = select(1.0, max(saturate(textureLoad(pic, q, 0).a / max(u.keep, 1e-6) - 0.35) * (1.0 - 0.45 * gone), 0.8 * thick), u.keep > 0.0);
  if (wanted <= 0.0) { textureStore(dst, q, c); return; }
  let base = vec2i(floor(p / s)); let far = 0.25 * (l * l + w * w); let stride = select(16, 32, all_ > 60);
  for (var i = 0; i < all_; i++) {
    let k = (i * stride + i32(u.layer) * 5) % all_; let o = vec2i(k % n, k / n) - base + reach; let cell = base + ((o % n) + n) % n - reach;
    let at = (vec2f(cell) + vec2f(h(cell, 1u), h(cell, 2u))) * s; let d = p - at;
    if (dot(d, d) >= far) { continue; }
    let where_ = inside(vec2i(at)); let t = textureLoad(slope, where_, 0).xyz / 300.0; let turn = vec2f(t.x - t.z, 2.0 * t.y);
    // Where no form leads the brush, it swings loosely, across in some places and upright in others.
    let sure = length(turn) / (t.x + t.z + 1e-4) * saturate((t.x + t.z) * 300.0); let free = 0.12 * sin(at.x / f32(u.size.x) * 9.0 + at.y / f32(u.size.x) * 5.0) + (h(cell, 3u) - 0.5) * 0.9 + select(0.0, 1.5708, h(cell, 9u) < 0.5 + 1.5 * cloud(at / u.unit / 75.0, 34u));
    let two = -turn / max(length(turn), 1e-9) * sure + vec2f(cos(2.0 * free), sin(2.0 * free)) * (1.0 - sure) * 0.6; let a = 0.5 * atan2(two.y, two.x); let dir = vec2f(cos(a), sin(a));
    let x = dot(d, dir) / (0.5 * l); let y = dot(d, vec2f(-dir.y, dir.x)) / (0.5 * w) + (h(cell, 4u) - 0.5) * 0.5 * x * x;
    if (abs(x) >= 1.0 || abs(y) >= 1.0) { continue; }
    let hair = hairs(y * 5.0 + 9.0 * h(cell, 5u), cell); let load = saturate(saturate((1.0 - abs(x)) * 3.0) * 1.5 - hair * 0.75 * (0.7 + 0.3 * x)) * saturate((1.0 - abs(y)) * 2.6);
    // No two strokes come out of the pot alike: a little lighter or darker, a little warmer or cooler.
    // Over larger places the pot itself drifts between ochre and violet, lighter and darker. White paint has less of it.
    let tint = textureLoad(colour, where_, 0).rgb; let pot = at / u.unit; let grey = (tint.r + tint.g + tint.b) / 3.0; let full = (0.4 + 0.6 * grey) * (1.0 - 0.6 * smoothstep(0.72, 0.95, grey));
    let warm = ((h(cell, 6u) - 0.5) * 0.030 + 0.014 * cloud(pot / 48.0, 3u) + 0.018 * cloud(pot / 17.0 + 50.0, 4u)) * full;
    let rose = ((h(cell, 10u) - 0.5) * 0.008 + 0.034 * max(0.0, cloud(pot / 19.0 + 20.0, 5u) - 0.05)) * full;
    let tone = ((h(cell, 8u) - 0.5) * 0.140 + 0.030 * cloud(pot / 24.0 + 30.0, 7u) + 0.045 * cloud(pot / 9.0 + 70.0, 9u)) * (0.4 + 0.6 * grey);
    let paint = tint + tone + vec3f(warm + rose, warm * 0.30 - 0.6 * rose, 0.5 * rose - warm);
    let gap = abs(paint - here); let off = max(gap.r, max(gap.g, gap.b)) / (u.tolerance * (1.0 + 1.2 * gone + 0.15 * thick)); let cover = load * u.strength * wanted * exp(-off * off);
    c = mix(c, vec4f(paint, (0.35 + 0.65 * hair) * load), cover);
  }
  textureStore(dst, q, c);
}`;
/** Light that rakes over the ridges of the paint and over the threads of the canvas. */
const hangWgsl = (deep: boolean): string => /* wgsl */ `${U}
@group(0) @binding(1) var pic: texture_2d<f32>;
@group(0) @binding(2) var painted: texture_2d<f32>;
@group(0) @binding(3) var${deep ? '<storage, read_write> dst: array<vec2u>' : ' dst: texture_storage_2d<rgba8unorm, write>'};
fn hash(p: vec3u) -> vec3f { var v = p * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> vec3u(16u); v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return vec3f(v) * 2.3283064365386963e-10; }
/**
 * How high the paint stands. Shade is thin and smooth, and the woven canvas shows through it here and there. Light is thick: there the
 * bristles of the strokes stand up and cover the canvas.
 */
fn relief(q: vec2i) -> f32 {
  let p = vec2f(q) / u.unit; let c = textureLoad(painted, inside(q), 0); let v = lum(c.rgb);
  let thick = smoothstep(0.55, 0.84, v) * smoothstep(-0.22, 0.14, cloud(p / 13.0, 33u) + 0.5 * cloud(p / 5.0, 35u));
  // The weave runs on without a gap and is almost equally strong everywhere, with its fine threads across. Only thick paint fills it. Threads
  // wander a little and differ in thickness, and never get finer than the picture can show.
  let fine = max(1.5, 2.3 / u.unit); let t = vec2f(p.x + 0.9 * cloud(p / vec2f(9.0, 26.0), 14u), p.y + 1.5 * cloud(p / vec2f(30.0, 7.0), 11u) + 0.9 * cloud(p / vec2f(12.0, 3.4), 44u)) / vec2f(1.5 * fine, fine); let id = vec2i(floor(t)); let f = sin(3.14159 * fract(t));
  let thread = f.y * (0.35 + 1.1 * grid(vec2i(id.y, i32(floor(p.x / 7.0 + 7.0 * grid(vec2i(id.y, 0), 39u)))), 38u)) + 0.30 * f.x * (0.4 + 1.2 * grid(vec2i(i32(floor(p.y / 5.0 + 7.0 * grid(vec2i(id.x, 1), 40u))), id.x), 41u));
  let crumbs = cloud(vec2f(p.x / 2.4 + 1.5 * cloud(p / 3.5, 15u), p.y / 1.3 + 1.5 * cloud(p / 4.0, 16u)), 17u);
  // Paint drags along the brush in short, flat ridges of every size.
  let ridges = cloud(vec2f(p.x / 9.0, p.y / 1.7 + 0.8 * cloud(p / 8.0, 45u)), 46u) + 0.9 * cloud(vec2f(p.x / 5.0, p.y / 1.05 + 0.6 * cloud(p / 5.0, 47u)), 48u);
  let dust = cloud(vec2f(p.x / 1.5, p.y / 0.75), 20u) + 0.7 * cloud(p / 0.7 + 3.0, 21u);
  return (0.5 + 2.8 * thick) * c.a + (1.0 - 0.55 * thick) * 0.52 * thread + (0.55 + 1.7 * thick) * crumbs + 1.15 * ridges + (0.75 + 0.5 * thick) * dust;
}
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= u.size)) { return; }
  let q = vec2i(g.xy); let e = max(1, i32(round(0.6 * u.unit))); let k = u.unit / f32(e);
  let here = relief(q); let slope = vec2f(relief(q + vec2i(e, 0)) - here, relief(q + vec2i(0, e)) - here) * k;
  // The last, thinnest brush draws what the broad ones have smeared: edges stand exact, but follow a hand that is not quite steady.
  let there = vec2f(q) / u.unit; let hand = vec2f(q) + u.unit * 0.8 * vec2f(cloud(there / 14.0, 42u), cloud(there / 14.0 + 40.0, 43u)); let i = vec2i(floor(hand)); let f = fract(hand);
  let line = mix(mix(textureLoad(pic, inside(i), 0).rgb, textureLoad(pic, inside(i + vec2i(1, 0)), 0).rgb, f.x), mix(textureLoad(pic, inside(i + vec2i(0, 1)), 0).rgb, textureLoad(pic, inside(i + vec2i(1, 1)), 0).rgb, f.x), f.y);
  let wet = textureLoad(painted, q, 0).rgb; let miss = abs(line - wet); let drawn = 0.9 * smoothstep(0.035, 0.10, max(miss.r, max(miss.g, miss.b))) * (1.0 - lost(there) * quiet(miss));
  // In the dark, thin lines such as strands of hair differ only a little from what lies round them. They are drawn too.
  let n = vec2i(hand); let w = max(1, i32(round(1.4 * u.unit))); let round_ = 0.25 * (lum(textureLoad(pic, inside(n + vec2i(w, 0)), 0).rgb) + lum(textureLoad(pic, inside(n - vec2i(w, 0)), 0).rgb) + lum(textureLoad(pic, inside(n + vec2i(0, w)), 0).rgb) + lum(textureLoad(pic, inside(n - vec2i(0, w)), 0).rgb));
  let thin = 0.85 * smoothstep(0.018, 0.05, abs(lum(line) - round_)) * (1.0 - smoothstep(0.32, 0.5, round_)); let body = mix(wet, line, max(drawn, thin)); let light = 0.040 * clamp(dot(slope, vec2f(0.45, -0.70)), -2.4, 2.4) * smoothstep(0.35, 1.2, u.unit) * smoothstep(0.02, 0.30, lum(body));
  var v = mix(textureLoad(pic, q, 0).rgb, body + light * mix(vec3f(1.0), body / max(lum(body), 0.05), 0.6), u.amount);
  let r = hash(vec3u(g.xy, u32(u.seed))); let r2 = hash(vec3u(g.yx, u32(u.seed) + 7919u));
  v += (r.x + r2.x - 1.0) * u.grain * (1.0 - 0.6 * dot(saturate(v), vec3f(0.2126, 0.7152, 0.0722)));
  v += (r - 0.5 + r2 - 0.5) / ${deep ? '1023.0' : '255.0'} * 0.5;
  let o = vec4f(saturate(v), 1.0);
  ${deep ? 'dst[g.y * u.size.x + g.x] = vec2u(pack2x16unorm(o.rg), pack2x16unorm(o.ba))' : 'textureStore(dst, g.xy, o)'};
}`;

/** Width and length of the strokes, how thick the paint lies, how much detail a place needs before it gets such strokes, and how far the colour may be off. */
const LAYERS = [[26, 90, 0.75, 0, 0.10], [13, 48, 0.7, 0, 0.055], [7, 22, 0.5, 0, 0.06], [3.2, 11, 0.5, 0, 0.07], [1.6, 8, 0.85, 0.012, 0.09]] as const;

/** Room for the numbers of every pass. */
const SLOTS = 64;

export class Painter {
  private readonly gpu: Gpu;
  private readonly uniforms: GPUBuffer;
  private size = '';
  private sheets: GPUTexture[] = [];
  constructor(gpu: Gpu) { this.gpu = gpu; this.uniforms = gpu.buffer('paint uniforms', 256 * SLOTS, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST); }

  /** The picture to paint goes here, ready for the screen and without grain. */
  source(w: number, h: number): GPUTexture {
    if (this.size !== `${w}x${h}`) {
      this.release(); this.size = `${w}x${h}`;
      this.sheets = Array.from({ length: 7 }, (_, i) => this.gpu.texture(`paint ${i}`, w, h, 'rgba16float', GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING));
    }
    return this.sheets[0];
  }

  async paint(encoder: GPUCommandEncoder, out: GPUTexture | GPUBuffer, { amount, brush, grain, seed }: { amount: number; brush: number; grain: number; seed: number }): Promise<void> {
    const g = this.gpu, deep = out instanceof GPUBuffer, [w, h] = this.size.split('x').map(Number), unit = w / 1000;
    const [blur, detail, join, slope, strokes, hang] = await Promise.all([g.compute('paint blur', BLUR), g.compute('paint detail', DETAIL), g.compute('paint join', JOIN), g.compute('paint slope', SLOPE), g.compute('paint strokes', STROKES), g.compute(deep ? 'paint hang deep' : 'paint hang', hangWgsl(deep))]);
    const [raw, pic, colour, forms, x, a, b] = this.sheets, all = new ArrayBuffer(256 * SLOTS); let slot = 0;
    const run = (pipeline: GPUComputePipeline, use: readonly (GPUTexture | GPUBuffer)[], v: { along?: readonly [number, number]; sigma?: number; layer?: number } = {}): void => {
      const at = slot++ * 256, [width, length, strength, keep, tolerance] = LAYERS[v.layer ?? 0], bw = width * brush, bl = length * brush;
      new Uint32Array(all, at).set([w, h]); new Int32Array(all, at + 16).set(v.along ?? [0, 0]); new Uint32Array(all, at + 52).set([v.layer ?? 0]);
      new Float32Array(all, at + 8, 2).set([unit, amount]); new Float32Array(all, at + 24, 7).set([v.sigma ?? 0, Math.ceil((bl / 2 + bw) / (bw * 0.95)), bw, bl, strength, keep, tolerance]); new Float32Array(all, at + 56, 2).set([grain, seed]);
      const p = encoder.beginComputePass(); p.setPipeline(pipeline);
      p.setBindGroup(0, g.device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: this.uniforms, offset: at, size: 64 } }, ...use.map((r, i) => ({ binding: i + 1, resource: r instanceof GPUBuffer ? { buffer: r } : r.createView() }))] }));
      p.dispatchWorkgroups(Math.ceil(w / 8), Math.ceil(h / 8)); p.end();
    };
    const soften = (from: GPUTexture, to: GPUTexture, sigma: number, between = x): void => { run(blur, [from, between], { along: [1, 0], sigma: sigma * unit }); run(blur, [between, to], { along: [0, 1], sigma: sigma * unit }); };
    soften(raw, a, 5); run(detail, [raw, a, b]); soften(b, colour, 2.3); run(join, [raw, colour, pic]);
    soften(pic, a, 6 * brush);
    let under = a, over = b;
    for (let layer = 0; layer < LAYERS.length; layer++) {
      const width = LAYERS[layer][0] * brush;
      soften(pic, colour, 0.9); run(slope, [colour, forms]); soften(forms, forms, width * 0.9);
      soften(pic, colour, width * 0.28); run(strokes, [pic, colour, forms, under, over], { layer }); [under, over] = [over, under];
    }
    run(hang, [raw, under, out]);
    g.device.queue.writeBuffer(this.uniforms, 0, all, 0, slot * 256);
  }
  private release(): void { this.gpu.free(...this.sheets); this.sheets = []; this.size = ''; }
  dispose(): void { this.release(); this.gpu.free(this.uniforms); }
}
