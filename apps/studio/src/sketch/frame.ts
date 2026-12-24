import * as three from 'three/webgpu';
import * as tsl from 'three/tsl';
import { capLoops } from '../code/loops.ts';
import { nextShare, pace } from './pace.ts';
import { linked, mark, unmark, type Fault, type Made, type Order, type Report, type Shader, type Spot } from './report.ts';

/**
 * Runs one TSL sketch. This page has an origin of its own, may load two files and may connect to nothing, so a sketch
 * can only compute, draw and talk to the studio window through `postMessage`.
 *
 * Every node remembers where in the sketch it was made. While three.js writes the shader, each line of WGSL gets a note
 * with the lines of the sketch that are in it.
 */
const STUDIO = `http://127.0.0.1:${location.port}`;
const tell = (r: Report): void => parent.postMessage(r, STUDIO);
const now = (): number => performance.now(), canvas = document.querySelector('canvas')!;

/* eslint-disable @typescript-eslint/no-explicit-any -- the insides of three.js that this page reads have no types. */
type AnyNode = any; type Builder = any;
const NodeBase = three.Node as AnyNode;
let sketch = '', code = '', target: { spot: Spot; done: WeakSet<object>; type: string } | null = null, moves = false;
let made = new Map<string, Made>();
Error.stackTraceLimit = 60;
NodeBase.captureStackTrace = true;
/** The innermost place of the sketch that took part in making this node. */
const places = new WeakMap<object, Spot | null>();
const placeOf = (n: AnyNode): Spot | null => {
  let p = places.get(n);
  if (p === undefined) { const f = n.stackTrace?.stack?.find((x: { file: string }) => x.file === sketch); places.set(n, (p = f ? { line: f.line, column: f.column } : null)); }
  return p;
};

/** Nodes that are being written, innermost last, with the lines of the sketch whose code has not reached a line of WGSL yet. */
let writing: { node: AnyNode; lines: Set<number>; last: string | null }[] = [];
const build = NodeBase.prototype.build;
NodeBase.prototype.build = function (builder: Builder, output: unknown) {
  if (builder.getBuildStage() !== 'generate') return build.call(this, builder, output);
  const place = placeOf(this), own = { node: this, lines: new Set<number>(place ? [place.line] : []), last: null as string | null };
  if (this === tsl.time || this === tsl.deltaTime) moves = true;
  writing.push(own);
  let result: string;
  try { result = build.call(this, builder, output); } finally { writing.pop(); }
  const outer = writing.at(-1);
  if (outer) for (const l of own.lines) outer.lines.add(l);
  if (place && typeof result === 'string') {
    const type = String(this.getNodeType(builder) ?? 'void'), wgsl = own.last ?? result.trim(), key = `${place.line}:${place.column}`;
    // Once a node is in a variable, every further use only says its name, which explains nothing.
    const had = made.get(key), first = !had || (had.stage !== 'fragment' && builder.shaderStage === 'fragment') || (had.stage === builder.shaderStage && !/^\w+$/.test(wgsl));
    if (wgsl && first) made.set(key, { ...place, type, wgsl: wgsl.slice(0, 600), stage: builder.shaderStage === 'vertex' ? 'vertex' : 'fragment' });
    if (target && builder.shaderStage === 'fragment' && place.line === target.spot.line && place.column === target.spot.column && !target.done.has(this)) {
      const as = widened(result, String(output && output !== 'void' && typeof output === 'string' ? output : type));
      if (as) { target.done.add(this); target.type = type; builder.addLineFlowCode(`${VALUE} = ${as}`, this); }
    }
  }
  return result;
};
const Lines = (three as AnyNode).NodeBuilder.prototype;
for (const name of ['addLineFlowCode', 'addFlowCode'] as const) {
  const plain = Lines[name];
  Lines[name] = function (code: string, ...rest: unknown[]) {
    const own = writing.at(-1);
    if (!own || !code.trim()) return plain.call(this, code, ...rest);
    // The line that makes this statement comes first, then those whose values are written inside of it.
    const main = placeOf(own.node)?.line ?? Math.max(...own.lines), lines = own.lines.size ? [main, ...[...own.lines].filter((l) => l !== main).sort((a, b) => a - b)] : [];
    // What was written here is on its line now. Whoever uses it later only names a variable.
    own.lines.clear(); own.last = code.trim().replace(/\/\*#[\d,]+\*\//g, '');
    return plain.call(this, mark(code, lines), ...rest);
  };
}
/** Three numbers and a one that says "there is a value here". */
const VALUE = 'genesis_value';
function widened(text: string, type: string): string | null {
  const m = /^(bool|float|int|uint|color|b?vec|ivec|uvec)([234])?$/.exec(type);
  if (!m) return null;
  const n = m[1] === 'color' ? 3 : Number(m[2] ?? 1), real = m[1] === 'bool' ? `select( 0.0, 1.0, ${text} )` : m[1] === 'bvec' ? `select( vec${n}<f32>( 0.0 ), vec${n}<f32>( 1.0 ), ${text} )` : n === 1 ? `f32( ${text} )` : `vec${n}<f32>( ${text} )`;
  return n === 1 ? `vec4<f32>( vec3<f32>( ${real} ), 1.0 )` : n === 2 ? `vec4<f32>( ${real}, 0.0, 1.0 )` : n === 3 ? `vec4<f32>( ${real}, 1.0 )` : `vec4<f32>( ( ${real} ).xyz, 1.0 )`;
}
/** A node that somebody uses like a number would silently become NaN. Now it says so. */
Object.defineProperty(NodeBase.prototype, Symbol.toPrimitive, { configurable: true, value(this: AnyNode, hint: string) { if (hint === 'string') return `[${this.type}]`; throw new TypeError('genesis:operator'); } });

// ---------------------------------------------------------------- what the sketch can import
const from = (all: object, key: string): string => { (globalThis as AnyNode)[key] = all; return URL.createObjectURL(new Blob([`const m = globalThis.${key};\n${Object.keys(all).filter((k) => k !== 'default').map((k) => `export const ${k} = m.${k};`).join('\n')}`], { type: 'text/javascript' })); };
const TSL = from(tsl, '__tsl'), THREE = from(three, '__three');

// ---------------------------------------------------------------- the picture
let faults: Fault[] = [], renderer: three.WebGPURenderer, id = 0;
let timer: three.GPUTimer;
/** Shader text to the lines of the sketch, for messages of the compiler. */
const fault = (message: unknown, at?: Partial<Spot> | null, severity: Fault['severity'] = 'error'): void => { const text = String(message).slice(0, 2000); if (faults.length < 20 && !faults.some((f) => f.message === text && f.line === at?.line)) faults.push({ message: text, severity, ...(at?.line ? { line: at.line, ...(at.column ? { column: at.column } : {}) } : {}) }); };
three.setConsoleFunction((type: string, message: string, ...more: AnyNode[]) => { if (type === 'log' || /^THREE\.WebGPURenderer/.test(message)) return; const f = more[0]?.stack?.find?.((x: { file: string }) => x.file === sketch); fault([message, ...more.filter((x) => typeof x === 'string')].join(' ').replace(/^THREE\.(TSL: )?/, ''), f, type === 'error' ? 'error' : 'warning'); });

const scene = new three.Scene(), camera = new three.PerspectiveCamera(35, 1, 0.1, 50), flat = new three.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const key = new three.DirectionalLight(0xffffff, 2.4);
key.position.set(2.5, 3, 4); scene.add(key); scene.background = new three.Color(0x0b0b0b);
/** Soft lamps around the shape, because metal shows nothing but what is around it. Made once, when a lit sketch needs it. */
function studioLight(): void {
  if (scene.environment) return;
  const room = new three.Scene(), box = new three.BoxGeometry(), lamp = (x: number, y: number, z: number, w: number, h: number, d: number, light: number, tint = 0xffffff): void => { const m = new three.Mesh(box, new three.MeshBasicNodeMaterial({ color: new three.Color(tint).multiplyScalar(light), side: three.DoubleSide })); m.position.set(x, y, z); m.scale.set(w, h, d); room.add(m); };
  lamp(0, 0, 0, 20, 20, 20, 0.05); lamp(0, 7, 0, 7, 0.1, 5, 7); lamp(-7, 1, 2, 0.1, 5, 4, 4, 0xdfe9ff); lamp(7, 2, 3, 0.1, 6, 1.2, 9, 0xfff0dd); lamp(1, 0, -7, 6, 3, 0.1, 1.4);
  const maker = new three.PMREMGenerator(renderer); scene.environment = maker.fromScene(room, 0.03).texture; maker.dispose();
}
const SHAPES = { screen: () => new three.PlaneGeometry(2, 2), plane: () => new three.PlaneGeometry(2.4, 2.4, 256, 256), sphere: () => new three.SphereGeometry(1, 192, 128), box: () => new three.BoxGeometry(1.5, 1.5, 1.5, 64, 64, 64), torus: () => new three.TorusKnotGeometry(0.72, 0.26, 320, 48) } satisfies Record<string, () => three.BufferGeometry>;
type ShapeName = keyof typeof SHAPES;
const geometries = new Map<ShapeName, three.BufferGeometry>();
interface Piece { readonly mesh: three.Mesh; readonly shape: ShapeName; readonly material: AnyNode; readonly slots: Record<string, AnyNode> }
let piece: Piece | null = null, value: { mesh: three.Mesh; at: Spot } | null = null, yaw = 0.5, pitch = 0.35;
const SLOT = /^(color|opacity|position|normal|roughness|metalness|emissive|clearcoat|clearcoatRoughness|sheen|sheenRoughness|iridescence|iridescenceThickness|anisotropy|transmission|fragment|output)Node$/;

function assemble(slots: Record<string, AnyNode>, shape: ShapeName, showing: boolean): Piece {
  const lit = shape !== 'screen' && !showing, physical = Object.keys(slots).some((k) => /^(clearcoat|sheen|iridescence|anisotropy|transmission)/.test(k));
  const material: AnyNode = !lit ? new three.MeshBasicNodeMaterial() : physical ? new three.MeshPhysicalNodeMaterial() : new three.MeshStandardNodeMaterial({ roughness: 0.55 });
  material.side = three.DoubleSide;
  for (const [k, n] of Object.entries(slots)) material[k] = n;
  if (!geometries.has(shape)) geometries.set(shape, SHAPES[shape]());
  const mesh = new three.Mesh(geometries.get(shape)!, material);
  mesh.frustumCulled = false;
  return { mesh, shape, material, slots };
}
/** Share of the pixels that the sketch gets. It is below 1 only for a heavy one. */
let share = 1;
function place(): void {
  const w = canvas.clientWidth || 2, h = canvas.clientHeight || 2, dpr = Math.min(devicePixelRatio, 1.5, Math.sqrt(900_000 / (w * h))) * Math.sqrt(share);
  if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) { renderer.setPixelRatio(dpr); renderer.setSize(w, h, false); }
  camera.aspect = w / h; camera.position.set(Math.sin(yaw) * Math.cos(pitch) * 4.4, Math.sin(pitch) * 4.4, Math.cos(yaw) * Math.cos(pitch) * 4.4); camera.lookAt(0, 0, 0); camera.updateProjectionMatrix();
}
const eye = (p: Piece): three.Camera => (p.shape === 'screen' ? flat : camera);
const put = (mesh: three.Mesh): void => { for (const o of [...scene.children]) if ((o as three.Mesh).isMesh) scene.remove(o); scene.add(mesh); };

/**
 * Materials that nobody needs any more. three.js shares the buffer behind `time` between materials and frees it with
 * the first of them, so they go together with the one in use, which then gets a new one.
 */
const old: three.Material[] = [];
const retire = (m: three.Material): void => { old.push(m); };
function clear(): void { if (old.length < 24) return; for (const m of old.splice(0)) m.dispose(); piece?.material.dispose(); (quad.material as three.Material).dispose(); }

/** Runs the text as a module of its own. A script element reports the line of a mistake, which `import()` does not. */
async function load(code: string): Promise<Record<string, unknown> | null> {
  const url = URL.createObjectURL(new Blob([linked(code, TSL, THREE)], { type: 'text/javascript' })), script = document.createElement('script');
  sketch = url.split('/').pop()!; script.type = 'module'; script.src = url;
  const seen = faults.length;
  await new Promise<void>((done) => { const hear = (e: ErrorEvent): void => { if (e.filename === url || e.filename === '') { e.preventDefault(); caught(e.error ?? e.message, { line: e.lineno, column: e.colno }); } }; addEventListener('error', hear); const end = (): void => { removeEventListener('error', hear); done(); }; script.onload = end; script.onerror = () => { if (faults.length === seen) fault('The sketch did not load.'); end(); }; document.head.append(script); });
  script.remove();
  if (faults.length > seen) return null;
  try { return (await import(/* @vite-ignore */ url)) as Record<string, unknown>; } catch (e) { caught(e); return null; }
}
/** Reports an error at the innermost place of its stack that lies in the sketch. */
function caught(e: unknown, at?: Partial<Spot>): void {
  const stack = String((e as Error)?.stack ?? ''), i = stack.indexOf(`${sketch}:`), m = i < 0 ? null : /:(\d+):(\d+)/.exec(stack.slice(i + sketch.length));
  fault((e instanceof Error ? `${e.name}: ${e.message}` : String(e)).replace(/ 'blob:[^']*'/, ''), m ? { line: +m[1], column: +m[2] } : at);
}

async function run(text: string, n: number, at: Spot | null): Promise<void> {
  const start = now();
  id = n; code = text; faults = []; made = new Map(); moves = false; target = null;
  const out = await load(text);
  if (id !== n) return;
  let next: Piece | null = null, shaders: { vertexShader: string | null; fragmentShader: string | null } | null = null;
  if (out && !faults.some((f) => f.severity === 'error')) {
    try {
      const slots: Record<string, AnyNode> = {}, shape = (out['shape'] ?? 'screen') as ShapeName;
      if (!(shape in SHAPES)) fault(`genesis:shape ${String(shape).slice(0, 40)}`);
      for (const [k, x] of Object.entries(out)) {
        if (k === 'shape') continue;
        const node = typeof x === 'function' && !(x as AnyNode).isNode ? (x as () => unknown)() : x;
        if (!SLOT.test(k)) fault(`genesis:export ${k}`, null, 'warning'); else if (!(node as AnyNode)?.isNode) fault(`genesis:not-a-node ${k}`); else slots[k] = node;
      }
      if (Object.keys(slots).length === 0 && !faults.some((f) => f.severity === 'error')) fault('genesis:nothing');
      if (!faults.some((f) => f.severity === 'error')) {
        // Between two frames, because three.js loses a mesh that is drawn while its shader is still being compiled.
        await drawing; building = true;
        if (shape !== 'screen') studioLight();
        next = assemble(slots, shape, false); place(); put(next.mesh);
        shaders = await renderer.debug.getShaderAsync(scene, eye(next), next.mesh);
        await complaints(shaders.vertexShader); await complaints(shaders.fragmentShader);
        if (!faults.some((f) => f.severity === 'error')) { const s = await tryOut(next); if (s === null) fault('genesis:heavy'); else share = s; }
      }
    } catch (e) { caught(e); }
    building = false;
  }
  const bad = faults.some((f) => f.severity === 'error');
  if (next && !bad) { if (piece) retire(piece.material); piece = next; show(at); } else if (next) { retire(next.material); if (piece) put(piece.mesh); }
  clear();
  const strip = (s: string | null): Shader => unmark(s ?? '');
  if (id !== n) return;
  if (shaders && !bad) tell({ is: 'ran', id: n, made: [...made.values()], vertex: strip(shaders.vertexShader), fragment: strip(shaders.fragmentShader), moves, ms: now() - start });
  tell({ is: 'fault', id: n, faults });
  dirty = true;
}

/**
 * Draws, waits until the GPU is done and returns its time in ms. The clock of the GPU counts where there is one, because
 * another program on the same card, such as a film that renders, makes everybody wait and is not the sketch's fault.
 */
async function cost(draw: () => void): Promise<number> {
  const start = now(); timer.begin();
  let time: ReturnType<three.GPUTimer['end']>;
  try { draw(); } finally { time = timer.end(); drawing = (renderer.backend as AnyNode).device.queue.onSubmittedWorkDone(); }
  await drawing;
  return (await time.catch(() => null))?.delta ?? now() - start;
}
/** Finds out what the sketch costs, in pictures that nobody sees. */
async function tryOut(p: Piece): Promise<number | null> {
  const g = p.mesh.geometry, count = g.index?.count ?? g.attributes['position'].count, full = Math.sqrt(Math.min(900_000, canvas.clientWidth * canvas.clientHeight * Math.min(devicePixelRatio, 1.5) ** 2) || 1), aspect = Math.sqrt((canvas.clientWidth || 1) / (canvas.clientHeight || 1));
  const target = new three.RenderTarget(8, 8, { type: three.HalfFloatType, samples: 4 });
  try {
    return await pace(async (t) => {
      g.setDrawRange(0, Math.ceil((count * t.triangles) / 3) * 3); target.setSize(Math.max(4, Math.round(full * aspect * Math.sqrt(t.pixels))), Math.max(4, Math.round((full / aspect) * Math.sqrt(t.pixels))));
      return await cost(() => { renderer.setRenderTarget(target); renderer.render(scene, eye(p)); renderer.setRenderTarget(null); });
    }, count / 3);
  } finally { g.setDrawRange(0, Infinity); renderer.setRenderTarget(null); target.dispose(); }
}

/** The place of the sketch where somebody wrote this line of WGSL by hand, for `wgslFn`. Spaces may differ. */
function written(line: string, column: number): Spot | null {
  const bare = (s: string): string => s.replace(/\s/g, ''), want = bare(line);
  if (want.length < 4) return null;
  const all = code.split('\n'), i = all.findIndex((l) => bare(l) === want);
  if (i < 0) return null;
  let left = bare(line.slice(0, column)).length, k = 0;
  while (k < all[i].length && (/\s/.test(all[i][k]) || left-- > 0)) k++;
  return { line: i + 1, column: k + 1 };
}
/** What the compiler said about a shader. three.js compiles the same text only once, but its mistake counts every time. */
const said = new Map<string, Promise<readonly GPUCompilationMessage[]>>();
async function complaints(wgsl: string | null): Promise<void> {
  const lines = unmark(wgsl ?? '');
  for (const m of (await said.get(wgsl ?? '')) ?? []) fault(`WGSL: ${m.message}`, written(lines.text.split('\n')[m.lineNum - 1] ?? '', m.linePos - 1) ?? { line: lines.from[m.lineNum - 1]?.[0] });
}
function watch(device: GPUDevice): void {
  const make = device.createShaderModule.bind(device);
  // A GPU cannot be interrupted, so no loop of a sketch may run for long.
  device.createShaderModule = (d) => {
    const module = make({ ...d, code: capLoops(d.code, 'sketch', 20_000) }), info = module.getCompilationInfo();
    // Chrome sometimes never answers a second question about the same shader, and three.js asks one too.
    module.getCompilationInfo = () => info;
    if (said.size > 200) said.clear();
    said.set(d.code, info.then((x) => x.messages.filter((m) => m.type === 'error'), () => []));
    return module;
  };
  device.addEventListener('uncapturederror', (e) => { if (/WGSL|ShaderModule|Invalid (Render)?Pipeline/.test((e as GPUUncapturedErrorEvent).error.message)) return; fault(`WebGPU: ${(e as GPUUncapturedErrorEvent).error.message.split('\n')[0]}`, null, 'warning'); e.preventDefault(); });
  void device.lost.then((x) => { if (x.reason !== 'destroyed') { stopped = true; faults = []; fault('genesis:lost'); tell({ is: 'fault', id, faults }); } });
}

// ---------------------------------------------------------------- a value as colour
let values = 0, shot: three.RenderTarget | null = null, reading = false, read: { data: Float32Array; w: number; h: number } | null = null, mouse: { x: number; y: number } | null = null, lastRead = 0;
const low: AnyNode = tsl.uniform(0), high: AnyNode = tsl.uniform(1), quad = new three.QuadMesh(new three.NodeMaterial());
function show(at: Spot | null): void {
  if (value) { retire(value.mesh.material as three.Material); value = null; }
  target = null; read = null; dirty = true;
  if (!at || !piece) { tell({ is: 'showing', showing: null }); if (piece) put(piece.mesh); return; }
  target = { spot: at, done: new WeakSet(), type: '' };
  const { positionNode, ...parts } = piece.slots, p = assemble(positionNode ? { positionNode } : {}, piece.shape, true), out = tsl.property('vec4', VALUE);
  // three.js keeps shaders by their nodes, and this one differs from the picture's only in what is written down on the way.
  const name = `value ${++values}`; p.material.customProgramCacheKey = () => name;
  // The value is read last. Before it comes the whole sketch, whose results have to matter a little, or three.js leaves them out.
  p.material.outputNode = tsl.Fn(() => { const kept: AnyNode = tsl.float(0).toVar(); for (const n of Object.values(parts)) kept.addAssign(tsl.step(1e30, tsl.abs(tsl.vec4(n).x))); return tsl.vec4(out.xyz, (out as AnyNode).w.add(kept.mul(0))); })();
  p.material.blending = three.NoBlending; p.material.forceSinglePass = true;
  value = { mesh: p.mesh, at }; put(p.mesh);
}
/** Draws the value as numbers, reads them, and paints them between the smallest and the largest. */
function paintValue(p: Piece): void {
  const w = Math.max(16, Math.floor(canvas.width / 16) * 16), h = canvas.height;
  if (!shot || shot.width !== w || shot.height !== h) {
    shot?.dispose(); shot = new three.RenderTarget(w, h, { type: three.FloatType, magFilter: three.NearestFilter, minFilter: three.NearestFilter });
    const m: AnyNode = quad.material, t: AnyNode = tsl.texture(shot.texture), v: AnyNode = t.rgb.sub(low).div(tsl.max(high.sub(low), 1e-9)).clamp(0, 1);
    m.fragmentNode = tsl.vec4((tsl as AnyNode).sRGBTransferEOTF((tsl as AnyNode).select(t.a.greaterThan(0.5), v, tsl.vec3(0.09))), 1); m.toneMapped = false; m.needsUpdate = true;
  }
  const background = scene.background; scene.background = null;
  renderer.setRenderTarget(shot); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(scene, eye(p)); renderer.setRenderTarget(null); scene.background = background;
  quad.render(renderer);
  if (reading || now() - lastRead < 160) return;
  reading = true;
  const of = value, type = target?.type ?? '';
  void renderer.readRenderTargetPixelsAsync(shot, 0, 0, w, h).then((data) => {
    reading = false; lastRead = now();
    if (value !== of) return;
    read = { data: data as Float32Array, w, h };
    let a = Infinity, b = -Infinity, found = false;
    const n = /(\d)$/.exec(type) ? Math.min(3, +type.at(-1)!) : type === 'color' ? 3 : 1;
    for (let i = 0; i < read.data.length; i += 4) if (read.data[i + 3] > 0.5) { found = true; for (let k = 0; k < n; k++) { const x = read.data[i + k]; if (x < a) a = x; if (x > b) b = x; } }
    if (!found) { a = 0; b = 1; } else if (n > 1) { a = Math.min(0, a); b = Math.max(b, a + 1e-6); }
    if (Math.abs(a - low.value) + Math.abs(b - high.value) > 1e-6 * (b - a)) { low.value = a; high.value = b; dirty = true; }
    tell({ is: 'showing', showing: { type, low: a, high: b, found, here: under(n) } });
  }, () => { reading = false; });
}
function under(n: number): number[] | null {
  if (!mouse || !read) return null;
  const i = (Math.min(read.h - 1, Math.floor(mouse.y * read.h)) * read.w + Math.min(read.w - 1, Math.floor(mouse.x * read.w))) * 4;
  return read.data[i + 3] > 0.5 ? [...read.data.slice(i, i + n)] : null;
}

// ---------------------------------------------------------------- frames
let building = false, drawing: Promise<unknown> = Promise.resolve();
let dirty = true, playing = true, stopped = false, beat = 0, spent = 0;
async function frame(): Promise<void> {
  if (stopped) return;
  const p = piece;
  if (p && !building && !document.hidden && canvas.clientWidth > 0 && (dirty || value || (moves && playing))) {
    dirty = false; place();
    // The next frame waits until the GPU has finished this one, so a heavy sketch never piles up work.
    spent = await cost(() => { try { if (value) paintValue(p); else renderer.render(scene, eye(p)); } catch (e) { caught(e); piece = null; tell({ is: 'fault', id, faults }); } });
    // A heavy sketch loses pixels at once. One that got cheaper gains them back.
    if (piece === p) { const s = nextShare(share, spent, (moves && playing) || value !== null); if (s > share) dirty = true; share = s; }
  }
  if (now() - beat > 400) { beat = now(); tell({ is: 'beat', ms: p ? spent : 0, share }); }
  requestAnimationFrame(() => void frame());
}
canvas.addEventListener('pointermove', (e) => { mouse = { x: e.offsetX / canvas.clientWidth, y: e.offsetY / canvas.clientHeight }; if (e.buttons & 1 && piece && piece.shape !== 'screen') { yaw -= e.movementX * 0.008; pitch = Math.max(-1.5, Math.min(1.5, pitch + e.movementY * 0.008)); dirty = true; } });
canvas.addEventListener('pointerdown', (e) => canvas.setPointerCapture(e.pointerId));
canvas.addEventListener('pointerleave', () => { mouse = null; });
new ResizeObserver(() => { dirty = true; }).observe(canvas);

let queue: Promise<void> = Promise.resolve();
addEventListener('message', (e: MessageEvent<Order>) => {
  if (e.origin !== STUDIO || e.source !== parent) return;
  const m = e.data;
  if (m.do === 'run') { id = m.id; queue = queue.then(() => (id === m.id ? run(m.code, m.id, m.show) : undefined)); } else if (m.do === 'show') queue = queue.then(() => show(m.at)); else if (m.do === 'play') { playing = m.on; dirty = true; }
});

const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' }), device = await adapter?.requestDevice({ requiredFeatures: adapter.features.has('timestamp-query') ? ['timestamp-query'] : [] });
if (!device) { fault('genesis:no-webgpu'); tell({ is: 'fault', id: 0, faults }); } else {
  watch(device);
  renderer = new three.WebGPURenderer({ canvas, device, antialias: true });
  await renderer.init();
  timer = new three.GPUTimer(renderer);
  tell({ is: 'ready', names: Object.keys(tsl), methods: methodsOf() });
  void frame();
}
function methodsOf(): string[] { const out = new Set<string>(); for (let o = NodeBase.prototype; o && o !== Object.prototype; o = Object.getPrototypeOf(o)) for (const k of Object.getOwnPropertyNames(o)) if (typeof Object.getOwnPropertyDescriptor(o, k)?.value === 'function' && k in tsl) out.add(k); return [...out]; }
