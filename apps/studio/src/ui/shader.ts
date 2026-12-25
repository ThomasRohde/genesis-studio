import type { Environment, InstanceSet, Material, SceneValue, SurfaceProgram } from '@genesis/sdk';
import { DEFAULT_ENVIRONMENT, implicitsOf, pathTracerWgsl, programsOf, tracedOf } from '@genesis/render';
import { explain } from '../code/explain.ts';
import { NOWHERE, probeFinish } from '../code/probe.ts';
import { outline } from '../code/wgsl.ts';
import type { Problem } from './sandbox.ts';

/** WGSL of a draft: put in the place of the scene's own, checked by the compiler, and kept from hanging the GPU. */

/** The scene with some of its programs replaced. Shapes and materials without a change keep their identity. */
export function withPrograms(scene: SceneValue, drafts: ReadonlyMap<string, string>): SceneValue {
  const swap = (p: SurfaceProgram): SurfaceProgram => { const w = drafts.get(p.id); return w === undefined || w === p.wgsl ? p : { ...p, wgsl: w }; };
  const made = new Map<object, object>(), once = <T extends object>(from: T, make: () => T): T => { let x = made.get(from) as T | undefined; if (!x) made.set(from, (x = make())); return x; };
  return {
    ...scene,
    instances: scene.instances.map((set) => {
      const { shape, material } = set;
      const s = shape.kind === 'implicit' || shape.kind === 'traced' ? once(shape, () => { const program = swap(shape.program); return program === shape.program ? shape : { ...shape, program }; }) : shape;
      const m = material.finish ? once(material, () => { const program = swap(material.finish!.program); return program === material.finish!.program ? material : { ...material, finish: { ...material.finish!, program } }; }) : material;
      return s === shape && m === material ? set : { ...set, shape: s, material: m };
    }),
    ...(scene.medium ? { medium: { ...scene.medium, program: swap(scene.medium.program) } } : {}),
  };
}
const NOTHING = [0, 0, 0, 0] as const;
/**
 * The scene as a map of one value: programs that compute it paint it, everything else says that there is none. Glass
 * without the value goes away, because it would hide what is behind it.
 */
export function withValue(scene: SceneValue, shown: ReadonlyMap<string, string>): SceneValue {
  const made = new Map<string, SurfaceProgram>(), finishOf = (id: string, kind: 'finish' | 'implicit'): SurfaceProgram => { let p = made.get(`${kind} ${id}`); if (!p) made.set(`${kind} ${id}`, (p = probeFinish(id, shown.get(id)!, kind))); return p; };
  const plain = (name: string): Material => ({ name, baseColor: [NOWHERE, NOWHERE, NOWHERE], metallic: 0, roughness: 1 }), none = plain('no value'), materials = new Map<object, Material>();
  const { medium: _, beams: _b, beamRegion: _r, ...rest } = scene;
  return {
    // Without light, because the tracer drops paths whose light is not a sound number, and values can be anything.
    ...rest, lights: [],
    instances: scene.instances.flatMap((set): InstanceSet[] => {
      const { shape, material } = set, { finish } = material, own = finish && shown.has(finish.program.id) ? { ...finish, program: finishOf(finish.program.id, 'finish') } : null;
      const solid = !own && shape.kind === 'implicit' && shown.has(shape.program.id) ? { program: finishOf(shape.program.id, 'implicit'), a: shape.a ?? NOTHING, b: shape.b ?? NOTHING } : null, takes = own ?? solid;
      if (!takes) return (material.transmission ?? 0) > 0.5 ? [] : [{ ...set, material: none }];
      const key = own ? material : shape;
      let m = materials.get(key);
      if (!m) materials.set(key, (m = own ? { ...material, transmission: 0, thin: false, finish: own } : { ...plain('value'), finish: takes }));
      return [{ ...set, material: m }];
    }),
  };
}
/** Every program that a person can write and that this scene runs. */
export const shadersOf = (scene: SceneValue): readonly SurfaceProgram[] => [...programsOf(scene), ...implicitsOf(scene), ...tracedOf(scene).map((s) => s.program), ...(scene.medium ? [scene.medium.program] : [])];
/** Programs of the drafts that differ from what the scene uses now. */
export function changedIn(scene: SceneValue, drafts: ReadonlyMap<string, string>): Map<string, string> {
  const now = new Map(shadersOf(scene).map((p) => [p.id, p.wgsl]));
  return new Map([...drafts].filter(([id, w]) => now.has(id) && now.get(id) !== w));
}

/** Asks the compiler about the whole kernel and says where in the file each message belongs. Nothing runs. */
export async function checkShader(device: GPUDevice, scene: SceneValue, drafts: ReadonlyMap<string, string>, file: string): Promise<Problem[]> {
  const next = withPrograms(scene, drafts), code = pathTracerWgsl(programsOf(next), (next.environment ?? DEFAULT_ENVIRONMENT) as Environment, implicitsOf(next), tracedOf(next), next.medium);
  return checkKernel(device, code, drafts, file);
}
/** The same for a kernel that is put together already. */
export async function checkKernel(device: GPUDevice, code: string, drafts: ReadonlyMap<string, string>, file: string): Promise<Problem[]> {
  device.pushErrorScope('validation');
  const module = device.createShaderModule({ label: 'draft', code });
  const [info] = await Promise.all([module.getCompilationInfo(), device.popErrorScope()]);
  const lines = code.split('\n'), known = info.messages.some((m) => m.type === 'error') ? outline(code) : null;
  return info.messages.filter((m) => m.type === 'error').map((m): Problem => {
    for (const [id, text] of drafts) {
      const from = code.indexOf(text), first = from < 0 ? 0 : code.slice(0, from).split('\n').length, own = text.split('\n');
      if (from < 0 || m.lineNum < first || m.lineNum >= first + own.length) continue;
      const at = m.lineNum - first, line = findLine(own, at, file.split('\n'));
      const { say } = explain({ severity: 'error', message: m.message, from: m.offset, to: m.offset + m.length }, code, known!);
      return { severity: 'error', message: m.message, where: id, ...(say ? { say } : {}), ...(line === null ? { hint: own[at].trim() } : columnsOf(own[at], file.split('\n')[line], line, m.linePos, m.length)) };
    }
    return { severity: 'error', message: m.message, where: 'path tracer', hint: lines[m.lineNum - 1]?.trim() ?? '' };
  });
}
function columnsOf(own: string, inFile: string, line: number, column: number, length: number): Partial<Problem> {
  // The first line of a template stands behind the code that opens it.
  const shift = inFile.indexOf(own.trim()), start = shift < 0 ? 1 : shift + column - (own.length - own.trimStart().length);
  return { line: line + 1, column: Math.max(1, start), endLine: line + 1, endColumn: Math.max(1, start) + Math.max(1, Math.min(length, own.length)) };
}
/**
 * Finds a line of a program in the file that holds it. Lines with inserted values look different there, so the search
 * goes back to the nearest line above that is the same. Neighbours decide between equal lines.
 */
export function findLine(program: readonly string[], at: number, file: readonly string[]): number | null {
  const same = (a: string | undefined, b: string | undefined): boolean => a !== undefined && b !== undefined && a.trim() === b.trim();
  for (let back = 0; back <= 12 && at - back >= 0; back++) {
    const want = program[at - back].trim();
    if (want.length < 3) continue;
    let best = -1, most = -1;
    file.forEach((x, i) => {
      if (x.trim() !== want && !(want.length > 12 && x.includes(want))) return;
      let score = 0;
      for (let k = -4; k <= 4; k++) if (k !== 0 && same(program[at - back + k], file[i + k])) score++;
      if (score > most) { most = score; best = i; }
    });
    if (best >= 0 && best + back < file.length) return best + back;
  }
  return null;
}
