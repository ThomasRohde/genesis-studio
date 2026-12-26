import { describe, expect, it, vi } from 'vitest';
import type { Gpu } from '@genesis/gpu';
import type { Environment, FourNumbers } from '@genesis/sdk';
import { SkyPicture, skyPictureWgsl } from '../src/skypicture.ts';

const sky: Environment = { wgsl: 'fn environment(d: vec3f, a: vec4f, b: vec4f) -> vec3f { return a.xyz; }\nfn environment_soft(d: vec3f) -> vec3f { return d; }' };
const axes = { right: [1, 0, 0], up: [0, 1, 0], ahead: [0, 0, -1] }, one: FourNumbers = [1, 0, 0, 0], two: FourNumbers = [2, 0, 0, 0];
/** A card that compiles the full sky only when it is told to, and counts what is drawn. */
const card = () => {
  vi.stubGlobal('GPUBufferUsage', { UNIFORM: 64, COPY_DST: 8 }); vi.stubGlobal('GPUTextureUsage', { STORAGE_BINDING: 8, TEXTURE_BINDING: 4 });
  let compiled = (): void => {}; const full = new Promise<void>((r) => { compiled = r; }), drawn: string[] = [], picture = (width: number, height: number) => ({ width, height, createView: () => ({}) });
  let now = ''; const pass = { setPipeline: (p: { name: string }) => { now = p.name; }, setBindGroup: () => {}, dispatchWorkgroups: (x: number) => { drawn.push(`${now} ${x * 8}`); }, end: () => {} };
  const pipeline = (name: string) => ({ name, getBindGroupLayout: () => ({}) });
  const gpu = { compute: (_: string, code: string) => (code.includes('clamp(surroundings_soft(') ? Promise.resolve(pipeline('plain')) : full.then(() => pipeline('full'))), buffer: () => ({}), texture: (_: string, w: number, h: number) => picture(w, h), free: () => {},
    device: { createCommandEncoder: () => ({ beginComputePass: () => pass, finish: () => ({}) }), createBindGroup: () => ({}), queue: { writeBuffer: () => {}, submit: () => {} } } } as unknown as Gpu;
  return { gpu, compiled, drawn, out: picture(640, 360) as unknown as GPUTexture };
};

describe('the sky as a picture', () => {
  it('stands in with the soft surroundings until the full ones are compiled', async () => {
    const { gpu, compiled, drawn, out } = card(), s = new SkyPicture(gpu, sky, true), { better } = await s.draw(out, axes, one, one, false);
    expect(drawn).toEqual(['plain 640', 'plain 2048']); expect(better).not.toBeNull();
    compiled(); await better;
    expect((await s.draw(out, axes, one, one, false)).better).toBeNull(); expect(drawn.slice(2)).toEqual(['full 640', 'full 2048']);
  });
  it('waits for the full ones when a picture has to be right', async () => {
    const { gpu, compiled, drawn, out } = card(), s = new SkyPicture(gpu, sky, false), work = s.draw(out, axes, one, one, true);
    await new Promise((r) => setTimeout(r, 50)); expect(drawn).toEqual([]); compiled(); expect((await work).better).toBeNull(); expect(drawn).toEqual(['full 640']);
  });
  it('draws what mirrors show only when it changed', async () => {
    const { gpu, compiled, drawn, out } = card(), s = new SkyPicture(gpu, sky, true); compiled();
    await s.draw(out, axes, one, one, true); await s.draw(out, axes, one, one, true); await s.draw(out, axes, two, one, true);
    expect(drawn).toEqual(['full 640', 'full 2048', 'full 640', 'full 640', 'full 2048']);
  });
  it('draws them smaller when they move', async () => { const { gpu, compiled, drawn, out } = card(); compiled(); await new SkyPicture(gpu, { ...sky, b: (t) => [t, 0, 0, 0] }, true).draw(out, axes, one, one, true); expect(drawn).toEqual(['full 640', 'full 1024']); });
  it('hands on the numbers only to surroundings that take them', () => { expect(skyPictureWgsl(sky, true)).toContain('return environment_soft(d);'); expect(skyPictureWgsl(sky, false)).toContain('surroundings(d, seen.a, seen.b)'); });
});
