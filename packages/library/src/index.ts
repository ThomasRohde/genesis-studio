import { GeneratorRegistry, type AnyGenerator } from '@genesis/sdk';
import { waveCam } from './mechanics/wave-cam.ts';
import { epicyclicTrain } from './mechanics/epicyclic.ts';
import { balance } from './mechanics/balance.ts';
import { tourbillon } from './mechanics/tourbillon.ts';
import { movementFrame } from './mechanics/movement-frame.ts';
import { watchStudio } from './studio/lighting.ts';
import { rayToStone } from './studio/ray.ts';
import { importedModel } from './studio/model.ts';
import { moveInScene } from './studio/place.ts';
import { gyroidOrb } from './implicit/gyroid.ts';
import { cathedral, cathedralCamera, cathedralLight } from './implicit/cathedral.ts';
import { swatches } from './surface/swatches.ts';
import { orbitCamera } from './studio/cameras.ts';
import { blendCameras, framing, handheld, move, pathCamera, rackFocus } from './camera/index.ts';
import { spectrumEngine } from './optics/engine.ts';
import { opticsLight } from './optics/light.ts';
import { perfectOrder } from './order/ensemble.ts';
import { daylightStudio } from './order/daylight.ts';
import { simulationGenerators } from '@genesis/simulation';
import { worldGenerators } from './world/index.ts';
import { madeGenerators } from './made.ts';
import { shapeGenerators } from './shapes/index.ts';

export * from './surface/finishes.ts';
export * from './surface/metals.ts';
export * from './instances.ts';
export * from './camera/index.ts';
export * from './mechanics/wave-cam.ts';
export { waveCam, epicyclicTrain, balance, tourbillon, movementFrame, watchStudio, rayToStone, orbitCamera, gyroidOrb, swatches, cathedral, cathedralLight, cathedralCamera, spectrumEngine, opticsLight };

export { perfectOrder, daylightStudio };
export { audible } from './audible.ts';

export const generators: readonly AnyGenerator[] = [waveCam, epicyclicTrain, balance, tourbillon, movementFrame, watchStudio, rayToStone, orbitCamera, gyroidOrb, swatches, cathedral, cathedralLight, cathedralCamera, framing, move, rackFocus, handheld, blendCameras, pathCamera, spectrumEngine, opticsLight, moveInScene, importedModel];
const orderGenerators: readonly AnyGenerator[] = [perfectOrder, daylightStudio];
export const createLibrary = (): GeneratorRegistry => new GeneratorRegistry().register(...generators, ...orderGenerators, ...simulationGenerators, ...worldGenerators, ...shapeGenerators, ...madeGenerators);
