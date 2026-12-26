import { defineScene, ref } from '@genesis/sdk';

/** The quiet room with somebody in it. Her dark dress against the light wall is the strongest contrast, and the nape of her neck is the only warm light place beside the sun. */
export default defineScene({
  name: 'quiet-figure', title: 'Quiet figure', description: 'A woman stands at the window of an old room and reads. We see only her back.',
  seed: 4, duration: 8, fps: 24, loop: true, metresPerUnit: 0.001, aspect: [6, 5],
  nodes: [
    { id: 'room', generator: 'surroundings.quiet-room@1' },
    { id: 'woman', generator: 'interior.standing-woman@1', params: { x: 470, z: 560, turn: -26, look: -10, bow: 26, rest: -0.8 } },
    { id: 'camera', generator: 'camera.orbit@1', params: { azimuth: -90, elevation: 0, distance: 5300, targetX: 0, targetY: 1000, targetZ: 0, focalLength: 50, fStop: 11 } },
  ],
  output: [ref('room', 'scene'), ref('woman', 'scene')],
  shots: [{ id: 'main', start: 0, end: 8, camera: ref('camera', 'camera') }],
  grade: { exposure: 0.3, contrast: 1.18, bloom: 0.06, vignette: 0.24, grain: 0, paint: 1 },
});
