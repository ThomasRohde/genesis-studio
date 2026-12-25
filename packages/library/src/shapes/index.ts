import type { AnyGenerator } from '@genesis/sdk';
import { plainShapes } from './plain.ts';
import { solidText } from './text.ts';

/** Plain bodies and solid letters: what a scene is blocked out with. */
export const shapeGenerators: readonly AnyGenerator[] = [...plainShapes, solidText];
