import { describe, expect, it } from 'vitest';
import { createLibrary } from '../../library/src/index.ts';
import { validateDocument } from '@genesis/runtime';
import { LIQUID_FIELDS, surfaceProgram } from '../src/liquid.wgsl.ts';
import { liquid } from '../src/index.ts';
import alchemy from '../../../scenes/liquid-alchemy.scene.ts';

describe('liquid', () => {
  it('fits its step uniforms into one slot of 256 bytes and names each field once', () => {
    expect(16 + LIQUID_FIELDS.length * 4).toBeLessThanOrEqual(256);
    expect(new Set(LIQUID_FIELDS).size).toBe(LIQUID_FIELDS.length);
  });
  it('is described as a simulation that needs a GPU', () => {
    expect(liquid.temporal).toBe('stateful');
    expect(liquid.requires?.gpu).toBe(true);
  });
  it('gives every ray program names of its own, so that both liquids can be in one scene', () => {
    const names = (id: string): string[] => [...surfaceProgram(id, 'x').matchAll(/fn (\w+)/g)].map((m) => m[1]);
    expect(names('a').filter((n) => names('b').includes(n))).toEqual([]);
  });
});

describe('Liquid Alchemy', () => {
  it('is a valid document', () => expect(validateDocument(alchemy, createLibrary())).toEqual([]));
  it('covers every moment with exactly one shot', () => {
    const shots = [...alchemy.shots].sort((a, b) => a.start - b.start);
    expect(shots[0].start).toBe(0);
    expect(shots.at(-1)!.end).toBe(alchemy.duration);
    shots.slice(1).forEach((s, i) => expect(s.start).toBe(shots[i].end));
  });
});
