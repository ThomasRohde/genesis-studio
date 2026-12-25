import { StorageBufferAttribute } from 'three/webgpu';

/** The version of Three whose internals `lend` relies on. The tests fail when another one is installed. */
export const LENT_TO_THREE = '188';
/** Three keeps what it knows about an attribute here, and makes a buffer of its own only when there is none yet. */
export interface ThreeStore { get(attribute: unknown): { buffer?: unknown } }

/**
 * Lets shaders of Three read a buffer that belongs to the studio, because images of models may take hundreds of megabytes and are on
 * the card only once. Three destroys the buffer of every attribute that it forgets, also when the renderer goes. So take the buffer back
 * before that: Three then holds an empty stand-in, and destroying it does nothing.
 */
export function lend(store: ThreeStore, buffer: GPUBuffer): { readonly attribute: StorageBufferAttribute; takeBack(): void } {
  const attribute = new StorageBufferAttribute(new Uint32Array(1), 1);
  store.get(attribute).buffer = buffer;
  return { attribute, takeBack: () => { store.get(attribute).buffer = { destroy: () => {} }; } };
}
