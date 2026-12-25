import { defineScene, ref, type SceneDocument } from '@genesis/sdk';

/** An empty stage that is ready for its first piece: a low plinth with a line of brass round it, in the light of a photo studio. The guide for agents starts from it. */
export const blankScene = (): SceneDocument => defineScene({
  name: 'untitled', title: 'Untitled', seed: 1, duration: 12, fps: 24, loop: true, metresPerUnit: 0.001,
  nodes: [
    { id: 'plinth', label: 'Plinth', generator: 'shape.cylinder@1', params: { diameter: 250, height: 22, rounding: 2, material: 'paint', color: [0.045, 0.043, 0.041], roughness: 0.5 } },
    { id: 'line', label: 'Line of brass', generator: 'shape.tube@1', params: { diameter: 330, wall: 2.4, height: 1.2, rounding: 0.4, material: 'brass' } },
    { id: 'light', label: 'Studio light', generator: 'lighting.product-studio@1' },
    { id: 'camera', label: 'Camera', generator: 'camera.orbit@1', params: { elevation: 14, distance: 1150, targetY: 38, focalLength: 80, sway: 9 } },
  ],
  output: [ref('plinth', 'scene'), ref('line', 'scene'), ref('light', 'scene')],
  shots: [{ id: 'main', label: 'Main', start: 0, end: 12, camera: ref('camera', 'camera') }],
});
