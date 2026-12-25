import { afterEach, describe, expect, it, vi } from 'vitest';
import { GenesisError } from '@genesis/sdk';
import { Gpu, watchLoss } from '../src/index.ts';

const MB = 2 ** 20, limits = { maxBufferSize: 256 * MB, maxStorageBufferBindingSize: 128 * MB, maxStorageBuffersPerShaderStage: 8 };
const codeOf = async (f: () => unknown): Promise<string> => { try { await f(); return 'fine'; } catch (e) { return e instanceof GenesisError ? e.diagnostics[0].code : String(e); } };
/** A card with the smallest limits, without a card. */
const device = { limits, features: new Set<string>(), addEventListener: () => {}, lost: new Promise(() => {}), createBuffer: (d: { size: number }) => ({ size: d.size, destroy: () => {} }), queue: { writeBuffer: () => {} } };
const adapter = { limits, features: new Set<string>(), info: { vendor: 'x', architecture: 'y' }, requestDevice: async () => device };
const plant = (gpu: unknown): void => { vi.stubGlobal('navigator', gpu === undefined ? {} : { gpu }); vi.stubGlobal('GPUBufferUsage', { STORAGE: 128, COPY_DST: 8 }); };
afterEach(() => vi.unstubAllGlobals());

describe('a computer that cannot draw', () => {
  it('says which of the three reasons it is', async () => {
    plant(undefined); expect(await codeOf(() => Gpu.request())).toBe('gpu.unavailable');
    plant({ requestAdapter: async () => null }); expect(await codeOf(() => Gpu.request())).toBe('gpu.no-adapter');
    plant({ requestAdapter: async () => ({ ...adapter, requestDevice: async () => { throw new Error('busy'); } }) }); expect(await codeOf(() => Gpu.request())).toBe('gpu.no-device');
  });
  it('refuses a buffer that is too large for it at once, and takes one that just fits', async () => {
    plant({ requestAdapter: async () => adapter });
    const gpu = await Gpu.request();
    expect(gpu.storage('grid', 128 * MB).size).toBe(128 * MB);
    expect(await codeOf(() => gpu.storage('grid', 128 * MB + 4))).toBe('gpu.limit');
    expect(gpu.memory.objects).toBe(1);
  });
});

describe('a card that stops', () => {
  const heard = async (own: boolean, reason: string): Promise<string[]> => {
    let end = (_: object): void => {}; const h: string[] = [], device = { lost: new Promise<object>((y) => { end = y; }), destroy: () => end({ reason: 'destroyed', message: 'closed' }) };
    watchLoss(device as never, (r) => h.push(r)); if (own) device.destroy(); else end({ reason, message: 'gone' }); await device.lost; return h;
  };
  it('is told whatever reason the browser gives, but not when the page closed it', async () => {
    expect(await heard(false, 'unknown')).toEqual(['unknown']); expect(await heard(false, 'destroyed')).toEqual(['destroyed']); expect(await heard(true, '')).toEqual([]);
  });
});
