import { defineScene, ref } from '@genesis/sdk';

/** Shows how things float: the buoy is built of plain shapes as if the water were flat at height 0, and `afloat` carries all of its parts over the waves of the sea. */
export default defineScene({
  name: 'buoy-at-sea', title: 'Buoy at sea', description: 'A red buoy with a lamp rides the swell in the evening. Small example of a sky, a sea and a thing that floats.',
  seed: 3, duration: 12, fps: 30, loop: true, metresPerUnit: 0.01,
  nodes: [
    { id: 'sky', generator: 'surroundings.sky@1', params: { sunHeight: 7, sunDirection: 62 } },
    { id: 'sea', generator: 'surroundings.sea@1', params: { waveHeight: 70, waveLength: 1500 } },
    { id: 'float', generator: 'shape.cylinder@1', label: 'Float', params: { diameter: 210, height: 90, rounding: 22, y: -45, color: [0.03, 0.03, 0.035], roughness: 0.6 } },
    { id: 'tower', generator: 'shape.cone@1', label: 'Tower', params: { bottom: 130, top: 46, height: 230, rounding: 6, y: 40, color: [0.5, 0.03, 0.015], roughness: 0.35 } },
    { id: 'collar', generator: 'shape.cylinder@1', label: 'Collar', params: { diameter: 74, height: 10, rounding: 3, y: 268, color: [0.03, 0.03, 0.035], roughness: 0.5 } },
    { id: 'lamp', generator: 'shape.capsule@1', label: 'Lamp', params: { diameter: 34, height: 58, y: 272, material: 'glow', color: [1, 0.55, 0.2], glow: 2 } },
    { id: 'buoy', generator: 'surroundings.afloat@1', label: 'Buoy', params: { length: 210, width: 210 }, inputs: { things: [ref('float', 'scene'), ref('tower', 'scene'), ref('collar', 'scene'), ref('lamp', 'scene')], sea: ref('sea', 'sea') } },
    { id: 'camera', generator: 'camera.orbit@1', params: { azimuth: 20, elevation: 7, distance: 1250, targetX: -90, targetY: 130, focalLength: 38, fStop: 11 } },
  ],
  output: [ref('sky', 'scene'), ref('sea', 'scene'), ref('buoy', 'scene')],
  shots: [{ id: 'main', start: 0, end: 12, camera: ref('camera', 'camera') }],
});
