import { ModelBuilder } from './build.ts';
import type { RawModel } from './format.ts';
import { readGltf } from './gltf.ts';
import type { Zip } from './png.ts';
import { MODEL_LIMITS, modelError, plainName } from './limits.ts';
import { readObj } from './obj.ts';
import { readStl } from './stl.ts';

export { MODEL_LIMITS } from './limits.ts';
export { checkedMaterial, decodeModel, encodeModel, MODEL_ID, readInfo, type ModelInfo, type RawMaterial, type RawModel } from './format.ts';

export { texelBytes } from './images.ts';
export { writePng, type Zip } from './png.ts';

export interface ModelFile { readonly name: string; readonly bytes: Uint8Array }
/** What a person can pick. The first four are models, the others belong to one. */
export const MODEL_ENDINGS = ['.glb', '.gltf', '.obj', '.stl'] as const, MODEL_BESIDE = ['.bin', '.mtl', '.png', '.jpg', '.jpeg', '.webp'] as const;
const ending = (name: string): string => /\.[a-z0-9]+$/i.exec(name)?.[0].toLowerCase() ?? '';

/** Reads one model from the files that belong to it. Everything in them is taken as a stranger's: checked, never run, and no address in them is opened. `zip` makes large PNG images smaller. Without it they keep their size in the file. */
export function readModel(files: readonly ModelFile[], zip: Zip | null = null): RawModel {
  const mains = files.filter((f) => (MODEL_ENDINGS as readonly string[]).includes(ending(f.name)));
  if (mains.length === 0) throw modelError('model.kind', files.length === 1 ? `the studio cannot read "${plainName(files[0].name, 'this file')}"` : 'there is no model among these files', 'it reads .glb, .gltf, .obj and .stl. Most 3D programs can export .glb');
  if (mains.length > 1) throw modelError('model.kind', 'these are several models', 'bring them in one after the other');
  if (files.reduce((n, f) => n + f.bytes.length, 0) > MODEL_LIMITS.bytes) throw modelError('model.size', `the files are larger than ${MODEL_LIMITS.bytes >> 20} MB`, 'export the model with smaller images, or with fewer triangles');
  const [main] = mains, name = main.name.split(/[\\/]/).at(-1)!, kind = ending(name), beside = new Map(files.filter((f) => f !== main).map((f) => [f.name.split(/[\\/]/).at(-1)!.toLowerCase(), f.bytes]));
  const b = new ModelBuilder(zip);
  if (kind === '.stl') readStl(b, main.bytes); else if (kind === '.obj') readObj(b, main.bytes, beside); else readGltf(b, main.bytes, beside);
  const title = plainName(name.slice(0, -kind.length).replace(/[_-]+/g, ' '), 'Model');
  return b.finish(title.charAt(0).toUpperCase() + title.slice(1), plainName(name, `model${kind}`));
}
