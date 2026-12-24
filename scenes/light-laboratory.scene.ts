import { defineScene, ref, type ParamTrack } from '@genesis/sdk';

/** Keys as [seconds, value]. */
const track = (node: string, param: string, ease: 'smooth' | 'linear' | 'out', ...keys: readonly (readonly [number, number])[]): ParamTrack => ({ node, param, keys: keys.map(([t, value]) => ({ t, value, ease })) });

/**
 * Units are millimetres. Every five seconds a pulse of white light is at the prism (0.6 s), at the mirrors (2.9 s) and in the
 * crystal (4.3 s). The mirrors swing while no pulse is near them. The last pulse is the brightest, and the loop closes on it.
 */
export default defineScene({
  name: 'light-laboratory',
  title: 'The Light Laboratory',
  description: 'White light falls apart in a prism, crosses the table as a rainbow, and 48 moving mirrors bring every colour back to one crystal at the same instant.',
  seed: 11, duration: 20, fps: 24, loop: true, metresPerUnit: 0.001, shutter: 0.5,
  nodes: [
    { id: 'engine', label: 'Spectrum engine', generator: 'optics.spectrum-engine@1' },
    { id: 'light', label: 'Dark laboratory', generator: 'lighting.optics-lab@1' },
    { id: 'cam-ride', label: 'Ride with the pulse', generator: 'camera.orbit@1', params: { focalLength: 38, fStop: 8 } },
    { id: 'cam-film', label: 'Soap film and grating', generator: 'camera.orbit@1', params: { targetY: 74, targetZ: -255, focalLength: 50, fStop: 8 } },
    { id: 'cam-heart', label: 'Inside the crystal', generator: 'camera.orbit@1', params: { targetX: 53, targetY: 51, targetZ: 187, focalLength: 60, fStop: 11 } },
    { id: 'cam-mirrors', label: 'Moving mirrors', generator: 'camera.orbit@1', params: { targetX: 268, targetY: 48, targetZ: 14, focalLength: 50, fStop: 9 } },
    { id: 'cam-wide', label: 'Whole table', generator: 'camera.orbit@1', params: { focalLength: 42, fStop: 10 } },
  ],
  tracks: [
    track('light', 'drift', 'linear', [0, 0], [20, 1]),
    // A stronger edge light draws the prism at the start, and the mirrors while they move.
    track('light', 'rim', 'linear', [0, 6], [1, 6], [2, 1.6], [9.68, 1.6], [9.7, 4], [12.58, 4], [12.6, 1.6]),
    // The fan of rays is thin light and needs more of it. The last pulse is the brightest, and the loop closes on it.
    track('engine', 'power', 'smooth', [0, 110000], [9.6, 110000], [10.4, 230000], [12.4, 230000], [13.2, 110000], [14.4, 110000], [15.4, 210000], [17, 210000], [18, 130000], [19.3, 380000], [19.6, 380000], [20, 110000]),
    // The target keeps pace with the light from the prism to the mirrors. Where the light goes from there is not shown yet.
    track('cam-ride', 'targetX', 'smooth', [0, -196], [0.8, -184], [2.85, 276], [4, 286]),
    track('cam-ride', 'targetZ', 'smooth', [0, 26], [0.8, 30], [2.85, -8], [4, -14]),
    track('cam-ride', 'targetY', 'smooth', [0, 60], [2.85, 54], [4, 54]),
    track('cam-ride', 'distance', 'smooth', [0, 205], [0.9, 225], [2.85, 360], [4, 310]),
    track('cam-ride', 'azimuth', 'smooth', [0, -58], [2.85, -112], [4, -120]),
    track('cam-ride', 'elevation', 'smooth', [0, 15], [2.85, 23], [4, 21]),
    track('cam-film', 'targetX', 'smooth', [4, -92], [5.1, -76], [6.9, 285], [7.3, 292]),
    track('light', 'prism', 'linear', [0, 14], [1.2, 14], [2, 0]),
    // While the first pulse is on its way the mirrors move little, so that no light sweeps over the prism.
    track('engine', 'swing', 'linear', [0, 3], [3.4, 3], [3.5, 13]),
    track('light', 'warm', 'linear', [0, 4], [1, 4], [2, 1.2]),
    track('cam-film', 'azimuth', 'smooth', [4, -101], [5.1, -101], [6.9, -134], [7.3, -136]),
    track('cam-film', 'elevation', 'smooth', [4, 12], [7.3, 19]),
    track('cam-film', 'distance', 'smooth', [4, 262], [5.1, 300], [6.9, 430], [7.3, 420]),
    // Into the crystal when the pulse arrives.
    track('cam-heart', 'azimuth', 'linear', [7.3, -132], [9.7, -106]),
    track('cam-heart', 'elevation', 'linear', [7.3, 12], [9.7, 20]),
    track('cam-heart', 'distance', 'linear', [7.3, 182], [9.7, 150]),
    // The mirrors swing, and every ray follows its mirror.
    track('cam-mirrors', 'azimuth', 'linear', [9.7, -90], [12.6, -116]),
    track('cam-mirrors', 'elevation', 'linear', [9.7, 27], [12.6, 37]),
    track('cam-mirrors', 'distance', 'linear', [9.7, 300], [12.6, 420]),
    // From above the whole table down to the crystal, which the last pulse reaches at 19.3 s.
    track('cam-wide', 'azimuth', 'linear', [12.6, -86], [20, -130]),
    track('cam-wide', 'elevation', 'out', [12.6, 50], [20, 26.5]),
    track('cam-wide', 'distance', 'out', [12.6, 960], [20, 278]),
    track('cam-wide', 'targetX', 'out', [12.6, 20], [20, 32]),
    track('cam-wide', 'targetY', 'out', [12.6, 10], [20, 28]),
    track('cam-wide', 'targetZ', 'out', [12.6, -30], [20, 200]),
  ],
  output: [ref('engine', 'scene'), ref('light', 'scene')],
  shots: [
    { id: 'ride', label: 'Ride', start: 0, end: 4, camera: ref('cam-ride', 'camera') },
    { id: 'film', label: 'Film and grating', start: 4, end: 7.3, camera: ref('cam-film', 'camera') },
    { id: 'heart', label: 'Inside the crystal', start: 7.3, end: 9.7, camera: ref('cam-heart', 'camera') },
    { id: 'mirrors', label: 'Moving mirrors', start: 9.7, end: 12.6, camera: ref('cam-mirrors', 'camera') },
    { id: 'wide', label: 'Whole table', start: 12.6, end: 20, camera: ref('cam-wide', 'camera') },
  ],
  grade: { exposure: 0.1, contrast: 1.18, saturation: 1.08, bloom: 0.05, vignette: 0.35, grain: 0.012 },
});
