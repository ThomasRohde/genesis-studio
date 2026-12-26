import { describe, expect, it } from 'vitest';
import { DEFAULT_ENVIRONMENT, pathTracerWgsl } from '../src/pathtracer.wgsl.ts';

describe('frosted glass', () => {
  it('looks for lamps through its surface, and leaves the kernels of other scenes alone', () => {
    for (const live of [false, true]) {
      expect(pathTracerWgsl([], DEFAULT_ENVIRONMENT, [], [], undefined, { live })).not.toMatch(/frosted_pdf/);
      expect(pathTracerWgsl([], DEFAULT_ENVIRONMENT, [], [], undefined, { live, frosted: true })).toMatch(/fn frosted_pdf[\s\S]*pb = frosted_pdf[\s\S]*pdf_prev = select\(0\.0, frosted_pdf/);
    }
  });
});
