import { defineScene, ref } from '@genesis/sdk';

/** Small, quick and still. Rendering regressions show up here first. */
export default defineScene({
  name: 'calibration', title: 'Calibration', description: 'Stock materials, finishes and an implicit surface under the product studio.',
  seed: 1, duration: 4, fps: 24, loop: true, metresPerUnit: 0.001,
  nodes: [
    { id: 'swatches', generator: 'material.swatches@1' },
    { id: 'orb', generator: 'implicit.gyroid-orb@1', params: { radius: 26, x: 0, y: 27, z: -95 } },
    { id: 'light', generator: 'lighting.product-studio@1' },
    { id: 'camera', generator: 'camera.orbit@1', params: { elevation: 24, distance: 560, targetY: 12, focalLength: 70, fStop: 32 } },
  ],
  output: [ref('swatches', 'scene'), ref('orb', 'scene'), ref('light', 'scene')],
  shots: [{ id: 'main', start: 0, end: 4, camera: ref('camera', 'camera') }],
});
