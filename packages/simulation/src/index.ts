import type { AnyGenerator } from '@genesis/sdk';
import { colony } from './colony.ts';
import { liquid } from './liquid.ts';
import { colonyVoice } from './moments.ts';
import { mirrorStage, voidStage } from './stage.ts';

export * from './kernels.ts';
export * from './sort.ts';
export * from './cloud.ts';
export * from './colony.ts';
export * from './liquid.ts';
export * from './moments.ts';
export { mirrorStage, voidStage };
export const simulationGenerators: readonly AnyGenerator[] = [colony, colonyVoice, liquid, mirrorStage, voidStage];
