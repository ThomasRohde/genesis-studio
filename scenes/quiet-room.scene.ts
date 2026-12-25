import { defineScene, ref } from '@genesis/sdk';

/** Few greys, one warm accent, and sunlight that draws the window on the floor. */
export default defineScene({
  name: 'quiet-room', title: 'Quiet room', description: 'An old room in the afternoon. The sun comes through thin curtains, and somebody has just left.',
  seed: 4, duration: 8, fps: 24, loop: true, metresPerUnit: 0.001, aspect: [6, 5],
  nodes: [
    { id: 'room', generator: 'surroundings.quiet-room@1' },
    { id: 'camera', generator: 'camera.orbit@1', params: { azimuth: -90, elevation: 0, distance: 5300, targetX: 0, targetY: 1000, targetZ: 0, focalLength: 50, fStop: 2.8 } },
  ],
  output: [ref('room', 'scene')],
  shots: [{ id: 'main', start: 0, end: 8, camera: ref('camera', 'camera') }],
  grade: { exposure: 0.3, contrast: 1.18, bloom: 0.06, vignette: 0.12, grain: 0, paint: 1 },
});
