import type { AnyGenerator } from '@genesis/sdk';
import * as files from './made/index.ts';

const isGenerator = (x: unknown): x is AnyGenerator => typeof x === 'object' && x !== null && 'id' in x && 'cook' in x && typeof x.cook === 'function';
/** What stands in `made/`: generators that were written in the studio, mostly by agents. Each file exports its own. */
export const madeGenerators: readonly AnyGenerator[] = Object.values(files as Record<string, object>).flatMap((f) => Object.values(f)).filter(isGenerator);
