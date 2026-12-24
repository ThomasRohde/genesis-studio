import { defineScene, ref, type ParamTrack } from '@genesis/sdk';

/** Keys as [seconds, value]. */
const track = (node: string, param: string, ease: 'smooth' | 'linear' | 'out', ...keys: readonly (readonly [number, number])[]): ParamTrack => ({ node, param, keys: keys.map(([t, value]) => ({ t, value, ease })) });

/**
 * A round world, 40 centimetres wide, with a piece cut out. One day lasts 24 seconds, and every shot is the cause of the next:
 * pressure, eruption (5.2 s), lava in the sea (from 8.6 s), storm with lightning (12.6 to 18 s), sunrise with a rainbow (19 to 22 s).
 * The last camera ends in the pose of the first, so the day begins again without a cut. The moments live in world/day.ts.
 */
export default defineScene({
  name: 'world-engine',
  title: 'World Engine',
  description: 'A small world cut open. The volcano that destroys it also makes its clouds, its rain and its forests, once a day, for ever.',
  seed: 7, duration: 24, fps: 24, loop: true, metresPerUnit: 0.002, shutter: 0.5,
  nodes: [
    { id: 'land', label: 'Land', generator: 'world.land@1' },
    { id: 'island', label: 'Rock, sea and magma', generator: 'world.island@1', inputs: { land: ref('land', 'land') } },
    { id: 'forest', label: 'Forest', generator: 'world.forest@1', inputs: { land: ref('land', 'land') } },
    { id: 'weather', label: 'Weather', generator: 'world.weather@1', inputs: { land: ref('land', 'land') } },
    { id: 'sky', label: 'Sun, moon and lightning', generator: 'world.sky@1' },
    { id: 'ring', label: 'Ring of the hours', generator: 'world.day-ring@1' },
    { id: 'cam-world', label: 'The world', generator: 'camera.orbit@1', params: { targetY: -8, focalLength: 50, fStop: 11 } },
    { id: 'cam-fire', label: 'Fire', generator: 'camera.orbit@1', params: { focalLength: 50, fStop: 11 } },
    { id: 'cam-steam', label: 'Steam', generator: 'camera.orbit@1', params: { targetX: -30, targetY: 6, targetZ: 13, focalLength: 50, fStop: 9 } },
    { id: 'cam-storm', label: 'Storm', generator: 'camera.orbit@1', params: { targetY: 12, focalLength: 42, fStop: 11 } },
    { id: 'cam-green', label: 'Green', generator: 'camera.orbit@1', params: { focalLength: 50, fStop: 11 } },
  ],
  tracks: [
    track('sky', 'clock', 'linear', [0, 0], [24, 24]),
    track('cam-world', 'azimuth', 'smooth', [0, -62], [4.6, -72]), track('cam-world', 'elevation', 'smooth', [0, 22], [4.6, 17]), track('cam-world', 'distance', 'smooth', [0, 372], [4.6, 300]),
    // Close to the crater for the blast, then back and up with the column until all of it stands in the picture.
    track('cam-fire', 'azimuth', 'smooth', [4.6, -118], [9.4, -84]), track('cam-fire', 'elevation', 'smooth', [4.6, 13], [6, 8], [9.4, 6]), track('cam-fire', 'distance', 'smooth', [4.6, 96], [5.4, 110], [8.4, 330], [9.4, 345]),
    track('cam-fire', 'targetY', 'smooth', [4.6, 39], [5.4, 46], [8.4, 27], [9.4, 26]),
    track('cam-steam', 'azimuth', 'linear', [9.4, -96], [13.2, -76]), track('cam-steam', 'elevation', 'smooth', [9.4, 9], [13.2, 13]), track('cam-steam', 'distance', 'smooth', [9.4, 74], [13.2, 128]), track('cam-steam', 'targetY', 'smooth', [9.4, 5], [13.2, 18]),
    track('cam-storm', 'azimuth', 'linear', [13.2, -84], [18.2, -60]), track('cam-storm', 'elevation', 'smooth', [13.2, 10], [18.2, 15]), track('cam-storm', 'distance', 'smooth', [13.2, 330], [18.2, 268]),
    track('cam-green', 'azimuth', 'smooth', [18.2, 14], [20.4, 2], [24, -62]), track('cam-green', 'elevation', 'smooth', [18.2, 14], [24, 22]), track('cam-green', 'distance', 'smooth', [18.2, 250], [24, 372]), track('cam-green', 'targetY', 'smooth', [18.2, 14], [24, -8]),
  ],
  output: ['island', 'forest', 'ring', 'weather', 'sky'].map((n) => ref(n, 'scene')),
  shots: [
    { id: 'world', label: 'The world', start: 0, end: 4.6, camera: ref('cam-world', 'camera') },
    { id: 'fire', label: 'Fire', start: 4.6, end: 9.4, camera: ref('cam-fire', 'camera') },
    { id: 'steam', label: 'Steam', start: 9.4, end: 13.2, camera: ref('cam-steam', 'camera') },
    { id: 'storm', label: 'Storm', start: 13.2, end: 18.2, camera: ref('cam-storm', 'camera') },
    { id: 'green', label: 'Green', start: 18.2, end: 24, camera: ref('cam-green', 'camera') },
  ],
  grade: { exposure: 0.35, contrast: 1.12, saturation: 1.05, bloom: 0.06, vignette: 0.3, grain: 0.01 },
});
