import { GeneratorRegistry, type AnyGenerator } from '@genesis/sdk';
import { waveCam } from './mechanics/wave-cam.ts';
import { epicyclicTrain } from './mechanics/epicyclic.ts';
import { balance } from './mechanics/balance.ts';
import { tourbillon } from './mechanics/tourbillon.ts';
import { movementFrame } from './mechanics/movement-frame.ts';
import { watchStudio } from './studio/lighting.ts';
import { gyroidOrb } from './implicit/gyroid.ts';
import { cathedral, cathedralCamera, cathedralLight } from './implicit/cathedral.ts';
import { swatches } from './surface/swatches.ts';
import { orbitCamera } from './studio/cameras.ts';
import { blendCameras, framing, handheld, move, pathCamera, rackFocus } from './camera/index.ts';
import { simulationGenerators } from '@genesis/simulation';

export * from './surface/finishes.ts';
export * from './surface/metals.ts';
export * from './instances.ts';
export * from './camera/index.ts';
export * from './mechanics/wave-cam.ts';
export { waveCam, epicyclicTrain, balance, tourbillon, movementFrame, watchStudio, orbitCamera, gyroidOrb, swatches, cathedral, cathedralLight, cathedralCamera };

export const generators: readonly AnyGenerator[] = [waveCam, epicyclicTrain, balance, tourbillon, movementFrame, watchStudio, orbitCamera, gyroidOrb, swatches, cathedral, cathedralLight, cathedralCamera, framing, move, rackFocus, handheld, blendCameras, pathCamera];
export const createLibrary = (): GeneratorRegistry => new GeneratorRegistry().register(...generators, ...simulationGenerators);
