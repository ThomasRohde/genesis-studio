import type { AnyGenerator } from '@genesis/sdk';
import { colony } from './colony.ts';
import { liquid } from './liquid.ts';
import { mirrorStage, voidStage } from './stage.ts';

export * from './kernels.ts';
export * from './sort.ts';
export * from './cloud.ts';
export * from './colony.ts';
export * from './liquid.ts';
export { mirrorStage, voidStage };
export const simulationGenerators: readonly AnyGenerator[] = [colony, liquid, mirrorStage, voidStage];
