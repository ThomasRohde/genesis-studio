import { describe, expect, it, vi } from 'vitest';
import { REVISION } from 'three';
// @ts-expect-error Three has no types for its insides
import Utils from 'three/src/renderers/webgpu/utils/WebGPUAttributeUtils.js';
import { lend, LENT_TO_THREE } from '../src/lend.ts';

describe('a buffer of the studio in Three', () => {
  it('needs a look at every new version of Three', () => {
    expect(REVISION, 'Three was updated. Read createAttribute and destroyAttribute in its WebGPUAttributeUtils.js: lend() needs that the first keeps a buffer that is already there, and that only the second destroys it. Then change LENT_TO_THREE').toBe(LENT_TO_THREE);
  });
  it('is used as it is, and never destroyed after it was taken back', () => {
    vi.stubGlobal('GPUBufferUsage', { INDEX: 16, STORAGE: 128 });
    const known = new Map<unknown, { buffer?: unknown }>(), made = vi.fn(() => ({ destroy: () => {} }));
    const backend = { device: { createBuffer: made, queue: { writeBuffer: () => {} } }, getBufferAttribute: (a: unknown) => a, get: (a: unknown) => { if (!known.has(a)) known.set(a, {}); return known.get(a)!; }, delete: (a: unknown) => known.delete(a) };
    const three = new (Utils as new (b: unknown) => { createAttribute(a: unknown, usage: number): void; destroyAttribute(a: unknown): void })(backend), destroy = vi.fn(), ours = { destroy } as unknown as GPUBuffer;
    const { attribute, takeBack } = lend(backend, ours);
    three.createAttribute(attribute, 128);
    expect(made, 'Three made a buffer of its own, so shaders no longer read the images').not.toHaveBeenCalled(); expect(backend.get(attribute).buffer).toBe(ours);
    takeBack(); three.destroyAttribute(attribute);
    expect(destroy, 'Three destroyed the buffer with the images, which other pictures still use').not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
