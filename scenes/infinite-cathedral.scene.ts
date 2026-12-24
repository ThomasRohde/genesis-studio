import { defineScene, ref } from '@genesis/sdk';

export default defineScene({
  name: 'infinite-cathedral', title: 'Infinite Cathedral',
  description: 'Gothic halls pierce a solid at every scale.',
  seed: 3, duration: 20, fps: 24, loop: true, metresPerUnit: 36, shutter: 0.5,
  nodes: [
    { id: 'halls', label: 'Halls', generator: 'implicit.cathedral@3' },
    { id: 'light', label: 'Light', generator: 'lighting.cathedral@3' },
    { id: 'camera', label: 'Spiral', generator: 'camera.cathedral-spiral@3' },
  ],
  output: [ref('halls', 'scene'), ref('light', 'scene')],
  shots: [{ id: 'journey', label: 'Journey', start: 0, end: 20, camera: ref('camera', 'camera') }],
  grade: { exposure: 0.6, contrast: 1.42, bloom: 0.08, vignette: 0.3 },
});
