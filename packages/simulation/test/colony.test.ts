import { describe, expect, it } from 'vitest';
import { createLibrary } from '../../library/src/index.ts';
import { validateDocument } from '@genesis/runtime';
import { COLONY_FIELDS } from '../src/colony.wgsl.ts';
import { colony } from '../src/index.ts';
import emergence from '../../../scenes/emergence.scene.ts';
import litHeart from '../../../scenes/emergence-lit-heart.scene.ts';

describe('colony', () => {
  it('fits its step uniforms into one slot of 256 bytes and names each field once', () => {
    expect(16 + COLONY_FIELDS.length * 4).toBeLessThanOrEqual(256);
    expect(new Set(COLONY_FIELDS).size).toBe(COLONY_FIELDS.length);
  });
  it('is described as a simulation that needs a GPU', () => {
    expect(colony.temporal).toBe('stateful');
    expect(colony.requires?.gpu).toBe(true);
  });
});

describe.each([['Emergence', emergence], ['Emergence, the lit heart', litHeart]] as const)('%s', (_, emergence) => {
  it('is a valid document', () => expect(validateDocument(emergence, createLibrary())).toEqual([]));
  it('covers every moment with exactly one shot', () => {
    const shots = [...emergence.shots].sort((a, b) => a.start - b.start);
    expect(shots[0].start).toBe(0);
    expect(shots.at(-1)!.end).toBe(emergence.duration);
    shots.slice(1).forEach((s, i) => expect(s.start).toBe(shots[i].end));
  });
});
