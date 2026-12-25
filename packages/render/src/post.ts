import type { Grade } from '@genesis/sdk';
import type { Gpu } from '@genesis/gpu';
import { Painter } from './paint.ts';

// Light scattered by a medium knows nothing of the surface behind it. It is accumulated behind the guides and filtered on its own.
const resolveWgsl = (air: boolean): string => /* wgsl */ `
struct U { size: vec2u, samples: f32, step: f32, strength: f32, a: f32, b: f32, c: f32 }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> accum: array<vec4f>;
@group(0) @binding(2) var<storage, read> guide: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> dst: array<vec4f>;
${air ? `@group(0) @binding(4) var<storage, read> raw: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> fog: array<vec4f>;` : ''}
fn lum(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= u.size)) { return; }
  let i = g.y * u.size.x + g.x;
  let n = max(1.0, u.samples);
  ${air ? 'var' : 'let'} c = accum[i] / n; let y = lum(c.rgb);
  let albedo = max(guide[i * 2u].rgb / n, vec3f(0.03));
  ${air ? 'var' : 'let'} variance = max(0.0, c.a - y * y) / n;               // variance of the mean
${air ? `  let a = raw[u.size.x * u.size.y * 2u + i] / n; let ya = lum(a.rgb); let va = max(0.0, a.a - ya * ya) / n;
  fog[i] = vec4f(a.rgb, va);
  c = vec4f(max(c.rgb - a.rgb, vec3f(0.0)), c.a); variance = max(variance - va, variance * 0.1);
` : ''}  dst[i] = vec4f(c.rgb / albedo, variance / pow(lum(albedo), 2.0));
}`;

// Lens blur and motion make the guides themselves noisy, and dividing by a noisy albedo puts that noise into the picture for good.
// Where the averaged normal is short, the guides are optically blurred anyway, so they are smoothed before anything relies on them.
const GUIDES = /* wgsl */ `
struct U { size: vec2u, samples: f32, step: f32, strength: f32, a: f32, b: f32, c: f32 }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> src: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> dst: array<vec4f>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= u.size)) { return; }
  let q = vec2i(g.xy); let i = g.y * u.size.x + g.x; let n = max(1.0, u.samples);
  let a = src[i * 2u] / n; let m = src[i * 2u + 1u] / n;
  // Smooth where neighbours differ by no more than sampling noise explains.
  let blur = (1.0 - pow(clamp(length(m.xyz), 0.0, 1.0), 4.0)) * u.a;
  var sa = a; var sm = m; var ws = 1.0;
  if (blur > 0.02) {
    let noise = 0.02 + u.b * blur / sqrt(n);
    for (var y = -4; y <= 4; y++) { for (var x = -4; x <= 4; x++) {
      let p = q + vec2i(x, y);
      if ((x == 0 && y == 0) || any(p < vec2i(0)) || any(p >= vec2i(u.size))) { continue; }
      let j = u32(p.y) * u.size.x + u32(p.x); let pa = src[j * 2u] / n; let pm = src[j * 2u + 1u] / n;
      let da = (pa.rgb - a.rgb) / noise; let dm = (pm.xyz - m.xyz) / (noise * 2.0);
      let w = exp(-f32(x * x + y * y) / (0.5 + 10.0 * blur) - dot(da, da) - dot(dm, dm));
      sa += pa * w; sm += pm * w; ws += w;
    } }
  }
  dst[i * 2u] = sa / ws * n; dst[i * 2u + 1u] = sm / ws * n;
}`;

/**
 * Uniform slot, distance between the pixels that are compared, and whether it is the last pass. The passes with even steps never
 * compare neighbours, so a lone bright pixel that survives the first pass comes back at every second pixel around it. One more
 * fine pass removes that grid. It takes every neighbour inside the blur disc of the lens, and every neighbour in fog at the same depth,
 * because real detail there is never so fine.
 */
const PASSES = [[1, 1, 0], [2, 2, 0], [3, 4, 0], [4, 8, 0], [5, 16, 0], [9, 1, 1]] as const;

// Edge-avoiding à-trous wavelet steered by the measured variance of each pixel (after Schied et al. 2017).
const atrousWgsl = (air: boolean): string => /* wgsl */ `
struct U { size: vec2u, samples: f32, step: f32, strength: f32, a: f32, b: f32, c: f32, focus: f32, lens: f32, last: f32 }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> src: array<vec4f>;
@group(0) @binding(2) var<storage, read> guide: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> dst: array<vec4f>;
fn lum(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }
fn at(q: vec2i) -> u32 { let s = clamp(q, vec2i(0), vec2i(u.size) - 1); return u32(s.y) * u.size.x + u32(s.x); }
// Radius of the blur disc in pixels. The guide holds the sum of log2(1 + depth) over the samples that met something. Nothing lies at infinity.
fn blur_radius(depth: f32, hits: f32) -> f32 { return u.lens * abs(1.0 / u.focus - select(0.0, 1.0 / max(exp2(depth / max(hits, 1e-6)) - 1.0, 1e-3), hits > 1e-3)); }
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= u.size)) { return; }
  let q = vec2i(g.xy); let i = at(q); let n = max(1.0, u.samples);
  let c = src[i]; let lc = lum(c.rgb);
  let ga = guide[i * 2u] / n; let gn = guide[i * 2u + 1u].xyz / n;
  // A pixel that missed the light by chance reports no variance, so its neighbours are asked as well.
  let r = select(1, i32(u.c), u.step < 1.5); var v = 0.0; var vw = 0.0;
  for (var y = -r; y <= r; y++) { for (var x = -r; x <= r; x++) { let w = f32((r + 1 - abs(x)) * (r + 1 - abs(y))); v += src[at(q + vec2i(x, y))].a * w; vw += w; } }
  let sigma = u.strength * sqrt(max(v / vw, 0.0)) + 1e-5;
  let dz = max(abs(guide[at(q + vec2i(1, 0)) * 2u].a - guide[at(q - vec2i(1, 0)) * 2u].a), abs(guide[at(q + vec2i(0, 1)) * 2u].a - guide[at(q - vec2i(0, 1)) * 2u].a)) / n * 0.5;
  // The averaged normal shortens where the lens or motion blurs the guides. Trust the guides less there.
  let trust = pow(clamp(length(gn), 0.0, 1.0), 12.0);
  // Where the lens blurs a pixel over a disc, detail much finer than the disc can only be noise. Neighbours well inside the
  // discs of both pixels count there as long as noise explains the difference. An outline against nothing has no such noise.
  // The comparison and the sum use light times colour, because colour is as noisy as light where the lens mixes surfaces.
  let disc = select(0.0, blur_radius(ga.a, guide[i * 2u + 1u].w / n), u.lens > 0.0); let colour = max(ga.rgb, vec3f(0.03));
  var kernel = array<f32, 3>(0.375, 0.25, 0.0625);
  var sum = c.rgb * 0.140625; var ws = 0.140625; var var_sum = c.a * 0.140625 * 0.140625;
  for (var y = -2; y <= 2; y++) { for (var x = -2; x <= 2; x++) {
    if (x == 0 && y == 0) { continue; }
    let o = vec2i(x, y) * i32(u.step); let p = q + o;
    if (any(p < vec2i(0)) || any(p >= vec2i(u.size))) { continue; }
    let j = at(p); let s = src[j];
    let pa = guide[j * 2u] / n; let pn = guide[j * 2u + 1u].xyz / n;
    let wl = exp(-abs(lum(s.rgb) - lc) / sigma);
    let wn = pow(clamp(dot(normalize(pn + 1e-6), normalize(gn + 1e-6)), 0.0, 1.0), mix(2.0, 128.0, trust)) * exp(-abs(length(pn) - length(gn)) * mix(2.0, 20.0, trust));
    let wz = exp(-abs(pa.a - ga.a) / (dz * length(vec2f(o)) + mix(0.05, 2e-4, trust)));
    let wa = exp(-length(pa.rgb - ga.rgb) * mix(3.0, 24.0, trust));
    ${air ? 'let wd = exp(-abs(pa.a - ga.a) / (dz * length(vec2f(o)) + 0.06)); let w = kernel[abs(x)] * kernel[abs(y)] * select(wl, 1.0, u.last > 0.5) * wd;   // fog has depth, but neither facets nor texture' : `let soft = select(0.0, 1.0 - smoothstep(0.2, 0.45, length(vec2f(o)) / max(min(disc, blur_radius(pa.a, guide[j * 2u + 1u].w / n)), 1e-3)), disc > 2.0); let base = kernel[abs(x)] * kernel[abs(y)]; let w = base * wl * wn * wz * wa * (1.0 - soft);
    if (soft > 0.0) { let ratio = max(pa.rgb, vec3f(0.03)) / colour; let lr = lum(max(pa.rgb, vec3f(0.03))) / lum(colour); let there = s.rgb * ratio; let gap = lum(there) - lc; let ww = base * soft * select(exp(-gap * gap / (9.0 * (max(v / vw, 0.0) + s.a * lr * lr) + 1e-12)), 1.0, u.last > 0.5); sum += there * ww; ws += ww; var_sum += s.a * lr * lr * ww * ww; }`}
    sum += s.rgb * w; ws += w; var_sum += s.a * w * w;
  } }
  dst[i] = vec4f(sum / ws, var_sum / (ws * ws));
}`;

// The light of beams comes from the photon pass, smooth enough to stay as it is. It lies behind the light of the medium.
// Coverage comes from the raw guides, because the smoothed ones would soften the outline.
const toTextureWgsl = (air: boolean, beams: boolean, transparent: boolean): string => /* wgsl */ `
struct U { size: vec2u, samples: f32, step: f32, strength: f32, a: f32, b: f32, c: f32 }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> src: array<vec4f>;
@group(0) @binding(2) var<storage, read> guide: array<vec4f>;
@group(0) @binding(3) var dst: texture_storage_2d<rgba16float, write>;
${air ? '@group(0) @binding(4) var<storage, read> fog: array<vec4f>;' : ''}
${beams || transparent ? `@group(0) @binding(${air ? 5 : 4}) var<storage, read> raw: array<vec4f>;` : ''}
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= u.size)) { return; }
  let i = g.y * u.size.x + g.x;
  let albedo = max(guide[i * 2u].rgb / max(1.0, u.samples), vec3f(0.03));
  textureStore(dst, g.xy, vec4f(min(src[i].rgb * albedo${air ? ' + fog[i].rgb' : ''}${beams ? ' + raw[u.size.x * u.size.y * 3u + i].rgb / max(1.0, u.samples)' : ''}, vec3f(60000.0)), ${transparent ? 'saturate(raw[i * 2u + 1u].w / max(1.0, u.samples))' : '1.0'}));
}`;

const DOWN = /* wgsl */ `
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var dst: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  let size = textureDimensions(dst); if (any(g.xy >= size)) { return; }
  let uv = (vec2f(g.xy) + 0.5) / vec2f(size); let t = 1.0 / vec2f(textureDimensions(src));
  var c = vec4f(0.0);                                      // 13 taps, stable under motion (Jimenez 2014)
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) { let w = f32((2 - abs(x)) * (2 - abs(y))) / 32.0; c += textureSampleLevel(src, smp, uv + vec2f(f32(x), f32(y)) * 2.0 * t, 0.0) * w; } }
  for (var y = -1; y <= 1; y += 2) { for (var x = -1; x <= 1; x += 2) { c += textureSampleLevel(src, smp, uv + vec2f(f32(x), f32(y)) * t, 0.0) * 0.125; } }
  textureStore(dst, g.xy, c);
}`;
const UP = /* wgsl */ `
@group(0) @binding(0) var low: texture_2d<f32>;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var dst: texture_storage_2d<rgba16float, write>;
@group(0) @binding(3) var here: texture_2d<f32>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  let size = textureDimensions(dst); if (any(g.xy >= size)) { return; }
  let uv = (vec2f(g.xy) + 0.5) / vec2f(size); let t = 1.0 / vec2f(textureDimensions(low));
  var c = vec4f(0.0);
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) { c += textureSampleLevel(low, smp, uv + vec2f(f32(x), f32(y)) * t, 0.0) * f32((2 - abs(x)) * (2 - abs(y))) / 16.0; } }
  textureStore(dst, g.xy, mix(textureLoad(here, g.xy, 0), c, 0.6));
}`;

/** The deep one writes 16 bits per channel into a buffer. Its dither suits the 10 bits of a video, which is where such a picture ends. */
const gradeWgsl = (deep: boolean, transparent: boolean, paint = false): string => /* wgsl */ `
struct G { exposure: f32, contrast: f32, saturation: f32, temperature: f32, bloom: f32, vignette: f32, grain: f32, seed: f32 }
@group(0) @binding(0) var<uniform> g: G;
@group(0) @binding(1) var hdr: texture_2d<f32>;
@group(0) @binding(2) var bloom: texture_2d<f32>;
@group(0) @binding(3) var smp: sampler;
@group(0) @binding(4) var${deep ? '<storage, read_write> dst: array<vec2u>' : ` dst: texture_storage_2d<${paint ? 'rgba16float' : 'rgba8unorm'}, write>`};
fn lum(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }
fn hash(p: vec3u) -> vec3f {
  var v = p * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> vec3u(16u); v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return vec3f(v) * 2.3283064365386963e-10;
}
// AgX by Troy Sobotka, polynomial fit by Benjamin Wrensch. MIT licence in THIRD_PARTY_NOTICES.md.
fn agx(x: vec3f) -> vec3f {
  let m = mat3x3f(0.842479062253094, 0.0423282422610123, 0.0423756549057051, 0.0784335999999992, 0.878468636469772, 0.0784336, 0.0792237451477643, 0.0791661274605434, 0.879142973793104);
  let v = saturate((log2(max(m * x, vec3f(1e-10))) + 12.47393) / 16.5);
  let v2 = v * v; let v4 = v2 * v2;
  return 15.5 * v4 * v2 - 40.14 * v4 * v + 31.96 * v4 - 6.868 * v2 * v + 0.4298 * v2 + 0.1191 * v - 0.00232;
}
fn agx_out(x: vec3f) -> vec3f {
  let m = mat3x3f(1.19687900512017, -0.0528968517574562, -0.0529716355144438, -0.0980208811401368, 1.15190312990417, -0.0980434501171241, -0.0990297440797205, -0.0989611768448433, 1.15107367264116);
  return m * x;                                            // already display-encoded
}
${transparent ? `fn tone(c: vec3f) -> vec3f {
  let v = pow(max(agx(max(c, vec3f(0.0))), vec3f(0.0)), vec3f(g.contrast));
  return agx_out(lum(v) + (v - lum(v)) * g.saturation);
}
` : ''}@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let size = textureDimensions(${deep ? 'hdr' : 'dst'}); if (any(id.xy >= size)) { return; }
  let uv = (vec2f(id.xy) + 0.5) / vec2f(size);
${transparent ? `  // No vignette: it belongs to the whole picture.
  let covered = mix(textureLoad(hdr, id.xy, 0), textureSampleLevel(bloom, smp, uv, 0.0), g.bloom);
  let share = max(covered.rgb, vec3f(0.0)) * exp2(g.exposure) * vec3f(1.0 + 0.18 * g.temperature, 1.0, 1.0 - 0.22 * g.temperature);
  var a = saturate(covered.a);
  // The grade works on the colour of what is there, not on its share of the pixel.
  let own = share / max(a, 1e-5); var v = tone(own);
  // Glow is light with hardly any coverage, and laying it over a picture would lose it. So it gets the alpha that is right in front of
  // black and of middle grey. The brighter a pixel is for its coverage, the more this counts.
  let glow = smoothstep(0.3, 2.0, max(own.r, max(own.g, own.b)));
  if (glow > 0.0 && a < 1.0) {
    let dark = saturate(tone(share)); let grey = saturate(tone(share + (1.0 - a) * 0.18));
    let fit = max(1.0 - lum(grey - dark) / lum(tone(vec3f(0.18))), max(dark.r, max(dark.g, dark.b)));
    let light = mix(saturate(v) * a, dark, glow); a = saturate(mix(a, fit, glow)); v = light / max(a, 1e-5);
  }
` : `  var c = textureLoad(hdr, id.xy, 0).rgb;
  c = mix(c, textureSampleLevel(bloom, smp, uv, 0.0).rgb, g.bloom);
  let q = (uv - 0.5) * vec2f(1.0, f32(size.y) / f32(size.x)) * 2.0;
  c *= mix(1.0, pow(1.0 / (1.0 + dot(q, q) * 0.55), 2.0), g.vignette);   // cos⁴-like falloff
  c *= exp2(g.exposure) * vec3f(1.0 + 0.18 * g.temperature, 1.0, 1.0 - 0.22 * g.temperature);
  var v = agx(max(c, vec3f(0.0)));
  v = pow(max(v, vec3f(0.0)), vec3f(g.contrast));
  v = lum(v) + (v - lum(v)) * g.saturation;
  v = agx_out(v);
`}  ${paint ? 'textureStore(dst, id.xy, vec4f(saturate(v), 1.0));   // grain and dither come after the brush' : `let r = hash(vec3u(id.xy, u32(g.seed))); let r2 = hash(vec3u(id.yx, u32(g.seed) + 7919u));
  v += (r.x + r2.x - 1.0) * g.grain * (1.0 - 0.6 * lum(saturate(v)));    // triangular luminance grain
  v += (r - 0.5 + r2 - 0.5) / ${deep ? '1023.0' : '255.0'} * 0.5;                               // breaks up banding
  let o = ${transparent ? 'select(vec4f(0.0), vec4f(saturate(v), a), a > 0.5 / ' + (deep ? '65535.0' : '255.0') + ')' : 'vec4f(saturate(v), 1.0)'};
  ${deep ? 'dst[id.y * size.x + id.x] = vec2u(pack2x16unorm(o.rg), pack2x16unorm(o.ba))' : 'textureStore(dst, id.xy, o)'};`}
}`;

/** Denoise, bloom, tone map and grade. Works on any HDR picture, so both backends share one look. */
export class PostChain {
  private readonly gpu: Gpu;
  private readonly sampler: GPUSampler;
  private size = '';
  private ping: GPUBuffer | null = null;
  private pong: GPUBuffer | null = null;
  private guides: GPUBuffer | null = null;
  private fog: GPUBuffer[] = [];
  /** Guide smoothing, tolerated guide noise and radius of the variance estimate. Measured with experiments/denoise.mjs. */
  tune: readonly [number, number, number] = [1, 4, 3];
  private hdr_: GPUTexture | null = null;
  private down: GPUTexture[] = [];
  private up: GPUTexture[] = [];
  private ldr_: GPUTexture | null = null;
  private deep_: GPUBuffer | null = null;
  private readonly uniforms: GPUBuffer[] = [];
  private painter: Painter | null = null;

  constructor(gpu: Gpu) {
    this.gpu = gpu;
    this.sampler = gpu.device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    for (let i = 0; i < 10; i++) this.uniforms.push(gpu.buffer(`post uniform ${i}`, 48, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST));
  }
  /** Linear HDR picture before bloom. */
  get hdr(): GPUTexture { if (!this.hdr_) throw new Error('nothing rendered yet'); return this.hdr_; }
  /** Final display-encoded picture. */
  get output(): GPUTexture { if (!this.ldr_) throw new Error('nothing rendered yet'); return this.ldr_; }

  private allocate(w: number, h: number): void {
    if (this.size === `${w}x${h}`) return;
    this.release();
    const g = this.gpu, S = GPUTextureUsage;
    this.ping = g.storage('post ping', w * h * 16);
    this.pong = g.storage('post pong', w * h * 16);
    this.guides = g.storage('post guides', w * h * 32);
    this.hdr_ = g.texture('post hdr', w, h, 'rgba16float', S.STORAGE_BINDING | S.TEXTURE_BINDING | S.COPY_SRC | S.COPY_DST | S.RENDER_ATTACHMENT);
    this.ldr_ = g.texture('post output', w, h, 'rgba8unorm', S.STORAGE_BINDING | S.TEXTURE_BINDING | S.COPY_SRC);
    for (let i = 0, x = w, y = h; i < 7 && Math.min(x, y) > 8; i++) {
      x = Math.max(1, x >> 1); y = Math.max(1, y >> 1);
      this.down.push(g.texture(`bloom down ${i}`, x, y, 'rgba16float', S.STORAGE_BINDING | S.TEXTURE_BINDING));
      this.up.push(g.texture(`bloom up ${i}`, x, y, 'rgba16float', S.STORAGE_BINDING | S.TEXTURE_BINDING));
    }
    this.size = `${w}x${h}`;
  }

  private pass(encoder: GPUCommandEncoder, pipeline: GPUComputePipeline, resources: readonly GPUBindingResource[], w: number, h: number): void {
    const p = encoder.beginComputePass();
    p.setPipeline(pipeline);
    p.setBindGroup(0, this.gpu.device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: resources.map((resource, binding) => ({ binding, resource })) }));
    p.dispatchWorkgroups(Math.ceil(w / 8), Math.ceil(h / 8));
    p.end();
  }

  /** Turns path tracer accumulation into the HDR texture. `strength` 0 skips denoising. `lens` is `PathTracer.lens`: with it, blurred areas get smoother. */
  async resolve(w: number, h: number, accum: GPUBuffer, raw: GPUBuffer, samples: number, strength: number, transparent = false, lens: readonly [number, number] = [1, 0]): Promise<void> {
    this.allocate(w, h);
    const px = w * h, beams = raw.size === px * 80, air = beams || raw.size === px * 48; // 32 bytes of guides per pixel, 16 more for the light of a medium, 32 more for beams
    if (!air && raw.size !== px * 32) throw new Error(`guide buffer of ${raw.size} bytes does not fit ${w}x${h}`);
    const g = this.gpu, tag = air ? ' with air' : '';
    const [guides, resolve, atrous, airAtrous, copy] = await Promise.all([g.compute('guides', GUIDES), g.compute(`resolve${tag}`, resolveWgsl(air)), g.compute('atrous', atrousWgsl(false)), air ? g.compute('atrous air', atrousWgsl(true)) : null, g.compute(`to-texture${tag}${beams ? ' and beams' : ''}${transparent ? ' and coverage' : ''}`, toTextureWgsl(air, beams, transparent))]);
    if (air && !this.fog.length) this.fog = [g.storage('post fog ping', w * h * 16), g.storage('post fog pong', w * h * 16)];
    let [fa, fb] = this.fog;
    const encoder = g.device.createCommandEncoder({ label: 'resolve' });
    const uniform = (i: number, step: number, last = 0): GPUBindingResource => {
      const d = new ArrayBuffer(48);
      new Uint32Array(d).set([w, h]); new Float32Array(d).set([samples, step, strength, ...this.tune, ...lens, last], 2);
      g.device.queue.writeBuffer(this.uniforms[i], 0, d);
      return { buffer: this.uniforms[i] };
    };
    let a = this.ping!, b = this.pong!;
    const guide = strength > 0 ? this.guides! : raw;
    if (strength > 0) this.pass(encoder, guides, [uniform(8, 0), { buffer: raw }, { buffer: guide }], w, h);
    this.pass(encoder, resolve, [uniform(0, 0), { buffer: accum }, { buffer: guide }, { buffer: a }, ...(air ? [{ buffer: raw }, { buffer: fa }] : [])], w, h);
    if (strength > 0) for (const [slot, step, last] of PASSES) { this.pass(encoder, atrous, [uniform(slot, step, last), { buffer: a }, { buffer: guide }, { buffer: b }], w, h); [a, b] = [b, a]; }
    if (strength > 0 && airAtrous) for (const [slot, step, last] of PASSES) { this.pass(encoder, airAtrous, [uniform(slot, step, last), { buffer: fa }, { buffer: guide }, { buffer: fb }], w, h); [fa, fb] = [fb, fa]; }
    this.pass(encoder, copy, [uniform(6, 0), { buffer: a }, { buffer: guide }, this.hdr_!.createView(), ...(air ? [{ buffer: fa }] : []), ...(beams || transparent ? [{ buffer: raw }] : [])], w, h);
    g.device.queue.submit([encoder.finish()]);
  }

  /** Makes the HDR target available to a backend that renders straight into it. */
  target(w: number, h: number): GPUTexture { this.allocate(w, h); return this.hdr_!; }

  async finish(grade: Grade, seed: number, transparent = false): Promise<GPUTexture> { await this.develop(grade, seed, false, transparent); return this.output; }
  /** The same picture with 16 bits per channel: RGBA in rows without padding, low byte first. */
  async finishDeep(grade: Grade, seed: number, transparent = false): Promise<GPUBuffer> { await this.develop(grade, seed, true, transparent); return this.deep_!; }

  private async develop(grade: Grade, seed: number, deep: boolean, transparent: boolean): Promise<void> {
    const amount = transparent ? 0 : (grade.paint ?? 0), paint = amount > 0;   // a cut-out has no canvas behind it
    const g = this.gpu, [down, up, final] = await Promise.all([g.compute('bloom down', DOWN), g.compute('bloom up', UP), g.compute(paint ? 'grade to paint' : deep ? 'grade deep' : 'grade', gradeWgsl(deep && !paint, transparent, paint))]);
    if (!paint) { this.painter?.dispose(); this.painter = null; }
    const encoder = g.device.createCommandEncoder({ label: 'post' });
    let src = this.hdr;
    for (const t of this.down) { this.pass(encoder, down, [src.createView(), this.sampler, t.createView()], t.width, t.height); src = t; }
    let low = src;
    for (let i = this.down.length - 2; i >= 0; i--) { const t = this.up[i]; this.pass(encoder, up, [low.createView(), this.sampler, t.createView(), this.down[i].createView()], t.width, t.height); low = t; }
    g.device.queue.writeBuffer(this.uniforms[7], 0, new Float32Array([grade.exposure, grade.contrast, grade.saturation, grade.temperature, grade.bloom, grade.vignette, grade.grain, seed]));
    const { width, height } = this.output;
    if (deep) this.deep_ ??= g.storage('post output deep', width * height * 8, GPUBufferUsage.COPY_SRC);
    const painter = paint ? (this.painter ??= new Painter(g)) : null;
    this.pass(encoder, final, [{ buffer: this.uniforms[7] }, this.hdr.createView(), low.createView(), this.sampler, painter ? painter.source(width, height).createView() : deep ? { buffer: this.deep_! } : this.output.createView()], width, height);
    await painter?.paint(encoder, deep ? this.deep_! : this.output, { amount, brush: grade.brush ?? 1, grain: grade.grain, seed });
    g.device.queue.submit([encoder.finish()]);
  }

  private release(): void {
    this.gpu.free(this.ping, this.pong, this.guides, ...this.fog, this.hdr_, this.ldr_, this.deep_, ...this.down, ...this.up);
    this.fog = []; this.down = []; this.up = []; this.ping = this.pong = this.guides = this.hdr_ = this.ldr_ = this.deep_ = null; this.size = '';
  }
  dispose(): void { this.release(); this.painter?.dispose(); this.gpu.free(...this.uniforms); }
}
