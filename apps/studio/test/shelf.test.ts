import { describe, expect, it } from 'vitest';
import { createLibrary } from '@genesis/library';
import { shelved } from '../src/ui/shelf-order.ts';

describe('the Library', () => {
  const all = createLibrary().list(), shelves = shelved(all);
  it('begins with shapes and materials, and leaves no part out', () => {
    expect(shelves.slice(0, 2).map((x) => x.name)).toEqual(['Shapes', 'Materials']);
    expect(shelves[0].parts[0].id).toBe('shape.sphere');
    expect(shelves.flatMap((x) => x.parts.map((g) => g.id)).sort()).toEqual(all.map((g) => g.id).sort());
  });
  it('puts an unknown kind on the last shelf', () => {
    expect(shelved([{ id: 'made.x', category: 'odd' }, { id: 'shape.box', category: 'shape' }]).map((x) => x.name)).toEqual(['Shapes', 'More']);
  });
});
