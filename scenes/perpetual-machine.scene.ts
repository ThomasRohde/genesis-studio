import { defineScene, ref } from '@genesis/sdk';

/** Units are millimetres. Everything turns from one shaft, and the loop closes exactly after 24 seconds. */
export default defineScene({
  name: 'perpetual-machine',
  title: 'Perpetual Machine',
  description: 'A horological sculpture. A cam raises 144 tappets in a travelling wave, and twelve spheres roll in its troughs for ever.',
  seed: 7, duration: 24, fps: 24, loop: true, metresPerUnit: 0.001, shutter: 0.5,
  nodes: [
    { id: 'wave', label: 'Wave and spheres', generator: 'mechanics.wave-cam@1' },
    { id: 'train', label: 'Planetary train', generator: 'mechanics.epicyclic-train@1' },
    { id: 'balance', label: 'Balance', generator: 'mechanics.balance@1' },
    { id: 'frame', label: 'Plates and bezel', generator: 'mechanics.movement-frame@1' },
    { id: 'light', label: 'Studio light', generator: 'lighting.product-studio@1' },
    { id: 'cam-hero', label: 'Hero camera', generator: 'camera.orbit@1', params: { azimuth: -90, elevation: 30, distance: 1010, focalLength: 85, fStop: 11, targetY: 28, sway: 12, focusOffset: -80 } },
    { id: 'cam-cradle', label: 'Cradle camera', generator: 'camera.orbit@1', params: { azimuth: -75, elevation: 14, distance: 330, targetRadius: 120, targetY: 58, focalLength: 100, fStop: 11, turns: 1 } },
    { id: 'cam-heart', label: 'Heart camera', generator: 'camera.orbit@1', params: { azimuth: -110, elevation: 52, distance: 520, targetY: 62, focalLength: 100, fStop: 5.6, sway: 6 } },
  ],
  output: [ref('wave', 'scene'), ref('train', 'scene'), ref('balance', 'scene'), ref('frame', 'scene'), ref('light', 'scene')],
  shots: [
    { id: 'hero', label: 'Hero', start: 0, end: 10, camera: ref('cam-hero', 'camera') },
    { id: 'cradle', label: 'Cradle', start: 10, end: 18, camera: ref('cam-cradle', 'camera') },
    { id: 'heart', label: 'Heart', start: 18, end: 24, camera: ref('cam-heart', 'camera') },
  ],
  grade: { exposure: 0, contrast: 1.18, saturation: 1.1, bloom: 0.05, vignette: 0.45, grain: 0.012 },
});
